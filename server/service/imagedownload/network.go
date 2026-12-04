package imagedownload

import (
	"context"
	"net"
	"net/http"
	"net/netip"
	"strings"
)

var blockedRanges = [...]netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("10.0.0.0/8"),
	netip.MustParsePrefix("100.64.0.0/10"), netip.MustParsePrefix("127.0.0.0/8"),
	netip.MustParsePrefix("169.254.0.0/16"), netip.MustParsePrefix("172.16.0.0/12"),
	netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("192.88.99.0/24"), netip.MustParsePrefix("192.168.0.0/16"),
	netip.MustParsePrefix("192.175.48.0/24"), netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"), netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("224.0.0.0/3"), netip.MustParsePrefix("2001::/23"),
	netip.MustParsePrefix("2001:db8::/32"), netip.MustParsePrefix("2002::/16"),
	netip.MustParsePrefix("3fff::/20"), netip.MustParsePrefix("2620:4f:8000::/48"),
}

var publicIPv6 = netip.MustParsePrefix("2000::/3")

func PublicAddress(address netip.Addr) bool {
	address = address.Unmap()
	if !address.IsValid() || address.Zone() != "" || !address.IsGlobalUnicast() {
		return false
	}
	if address.Is6() && !publicIPv6.Contains(address) {
		return false
	}
	for _, prefix := range blockedRanges {
		if prefix.Contains(address) {
			return false
		}
	}
	return true
}

func (download Download) dial(ctx context.Context, network, address string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(address)
	expectedPort := download.source.Port()
	if expectedPort == "" {
		switch download.source.Scheme {
		case "https":
			expectedPort = "443"
		case "http":
			expectedPort = "80"
		default:
			return nil, ErrURL
		}
	}
	if err != nil || !strings.EqualFold(host, download.source.Hostname()) || port != expectedPort {
		return nil, ErrURL
	}
	answers, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil || len(answers) == 0 {
		return nil, ErrAddress
	}
	for _, answer := range answers {
		if !PublicAddress(answer) {
			return nil, ErrAddress
		}
	}
	dialer := net.Dialer{}
	for _, answer := range answers {
		conn, dialErr := dialer.DialContext(ctx, network, net.JoinHostPort(answer.Unmap().String(), port))
		if dialErr == nil {
			return conn, nil
		}
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
	}
	return nil, ErrTransfer
}

func (download Download) fetch(ctx context.Context) (*http.Response, error) {
	transport := &http.Transport{Proxy: nil, DisableCompression: true, DisableKeepAlives: true,
		DialContext: download.dial, MaxResponseHeaderBytes: 1 << 20}
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport, Timeout: 0,
		CheckRedirect: func(*http.Request, []*http.Request) error { return ErrTransfer }}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, download.source.String(), nil)
	if err != nil {
		return nil, ErrURL
	}
	response, err := client.Do(request)
	if err != nil {
		return nil, ErrTransfer
	}
	if response.StatusCode != http.StatusOK {
		response.Body.Close()
		return nil, ErrTransfer
	}
	if response.ContentLength > download.maxBytes {
		response.Body.Close()
		return nil, ErrSize
	}
	return response, nil
}
