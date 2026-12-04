package imagedownload

import (
	"context"
	"crypto/rand"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"sync"
	"sync/atomic"
)

type relayResult struct {
	bytes int64
	err   error
}

type remoteStream struct {
	response *http.Response
	maximum  int64
	progress func(int, string)
}

type relay struct {
	server  *http.Server
	url     string
	claimed atomic.Bool
	result  chan relayResult
	done    chan error
	mutex   sync.Mutex
	workers sync.WaitGroup
	stopped bool
}

type transferWriter struct {
	writer   io.Writer
	bytes    int64
	total    int64
	reported int
	progress func(int, string)
}

func (writer *transferWriter) Write(data []byte) (int, error) {
	n, err := writer.writer.Write(data)
	writer.bytes += int64(n)
	if writer.total > 0 {
		percent := 5 + int(float64(writer.bytes)/float64(writer.total)*85)
		if percent > writer.reported {
			writer.reported = percent
			writer.progress(percent, "正在下载镜像")
		}
	}
	return n, err
}

func streamImage(response *http.Response, writer *transferWriter, maximum int64) error {
	_, err := io.CopyN(writer, response.Body, maximum)
	if err != nil && !errors.Is(err, io.EOF) {
		return ErrTransfer
	}
	if err == nil {
		var extra [1]byte
		n, readErr := io.ReadFull(response.Body, extra[:])
		if n > 0 {
			return ErrSize
		}
		if !errors.Is(readErr, io.EOF) {
			return ErrTransfer
		}
	}
	if writer.bytes == 0 || (response.ContentLength >= 0 && writer.bytes != response.ContentLength) {
		return ErrSize
	}
	return nil
}

func startRelay(ctx context.Context, source remoteStream) (*relay, error) {
	listener, err := (&net.ListenConfig{}).Listen(ctx, "tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, ErrTransfer
	}
	path := "/" + rand.Text()
	transfer := &relay{url: "http://" + listener.Addr().String() + path,
		result: make(chan relayResult, 1), done: make(chan error, 1)}
	transfer.server = &http.Server{MaxHeaderBytes: MaxJSONBytes, ErrorLog: log.New(io.Discard, "", 0)}
	transfer.server.Handler = http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		transfer.mutex.Lock()
		if request.Method != http.MethodGet || request.URL.Path != path || request.URL.RawQuery != "" ||
			transfer.stopped || !transfer.claimed.CompareAndSwap(false, true) {
			transfer.mutex.Unlock()
			http.NotFound(writer, request)
			return
		}
		transfer.workers.Add(1)
		transfer.mutex.Unlock()
		defer transfer.workers.Done()
		writer.Header().Set("Content-Type", "application/octet-stream")
		// Chunking makes an aborted transfer distinguishable from a clean EOF.
		if flusher, ok := writer.(http.Flusher); ok {
			flusher.Flush()
		}
		counter := &transferWriter{writer: writer, total: source.response.ContentLength, progress: source.progress}
		err := streamImage(source.response, counter, source.maximum)
		transfer.result <- relayResult{bytes: counter.bytes, err: err}
		if err != nil {
			panic(http.ErrAbortHandler)
		}
	})
	go func() { transfer.done <- transfer.server.Serve(listener) }()
	return transfer, nil
}

func (transfer *relay) close() error {
	transfer.mutex.Lock()
	transfer.stopped = true
	transfer.mutex.Unlock()
	closeErr := transfer.server.Close()
	serveErr := <-transfer.done
	transfer.workers.Wait()
	if errors.Is(serveErr, http.ErrServerClosed) {
		serveErr = nil
	}
	return errors.Join(closeErr, serveErr)
}
