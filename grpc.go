package main

// The three gRPC calls the game offers, over Go's own HTTP/2 client.
// gRPC on the wire is an HTTP/2 POST whose body is [flag byte][4-byte length][protobuf],
// with the result code in the trailers.

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

const (
	grpcService     = "/sc.game.telemetry.v1.GameTelemetryService/"
	maxMessageBytes = 4 << 20
	rpcTimeout      = 5 * time.Second
)

const (
	codeUnknown           = 2
	codeDeadlineExceeded  = 4
	codeResourceExhausted = 8
	codeUnimplemented     = 12
	codeUnavailable       = 14
	codeUnauthenticated   = 16
)

type grpcError struct {
	Code int
	Msg  string
}

func (e *grpcError) Error() string { return fmt.Sprintf("%s (gRPC code %d)", e.Msg, e.Code) }

func grpcCode(err error) int {
	var g *grpcError
	if errors.As(err, &g) {
		return g.Code
	}
	return -1
}

type grpcClient struct {
	addr, passphrase string
	http             *http.Client
	tr               *http.Transport
}

func newGRPCClient(addr, passphrase string) *grpcClient {
	p := new(http.Protocols)
	p.SetUnencryptedHTTP2(true) // the game serves plaintext HTTP/2
	tr := &http.Transport{
		Protocols:   p,
		Proxy:       nil, // never send the passphrase through a system proxy
		DialContext: (&net.Dialer{Timeout: 3 * time.Second}).DialContext,
	}
	return &grpcClient{addr: addr, passphrase: passphrase, tr: tr, http: &http.Client{
		Transport:     tr,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

func (c *grpcClient) close() { c.tr.CloseIdleConnections() }

func (c *grpcClient) call(ctx context.Context, method string, msg []byte) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, "POST", "http://"+c.addr+grpcService+method, bytes.NewReader(grpcFrame(msg)))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/grpc")
	req.Header.Set("Te", "trailers")
	req.Header.Set("User-Agent", "repeater/"+version)
	if c.passphrase != "" {
		req.Header.Set("Authorization", "Bearer "+c.passphrase)
	}
	res, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	if res.StatusCode != 200 {
		res.Body.Close()
		return nil, &grpcError{codeUnknown, "the listener on " + c.addr + " answered HTTP " + strconv.Itoa(res.StatusCode) + "; it is not the game"}
	}
	if err := grpcStatus(res.Header); err != nil { // an error with no body comes in the headers
		res.Body.Close()
		return nil, err
	}
	return res, nil
}

// grpcStatus reads the result out of headers or trailers; nil when OK or absent.
func grpcStatus(h http.Header) error {
	s := h.Get("Grpc-Status")
	if s == "" || s == "0" {
		return nil
	}
	n, err := strconv.Atoi(s)
	if err != nil {
		n = codeUnknown
	}
	msg := h.Get("Grpc-Message")
	if u, err := url.PathUnescape(msg); err == nil {
		msg = u
	}
	if msg == "" {
		msg = "the game refused the call"
	}
	return &grpcError{n, msg}
}

func grpcFrame(msg []byte) []byte {
	b := make([]byte, 5, 5+len(msg))
	binary.BigEndian.PutUint32(b[1:], uint32(len(msg)))
	return append(b, msg...)
}

func readGRPCFrame(r io.Reader) ([]byte, error) {
	var h [5]byte
	if _, err := io.ReadFull(r, h[:]); err != nil {
		return nil, err
	}
	n := binary.BigEndian.Uint32(h[1:])
	if h[0] != 0 {
		return nil, errors.New("the game sent a compressed message, which was not asked for")
	}
	if n > maxMessageBytes {
		return nil, fmt.Errorf("message of %d bytes is too large", n)
	}
	b := make([]byte, n)
	_, err := io.ReadFull(r, b)
	return b, err
}

// unary makes one request and returns the one answer.
func (c *grpcClient) unary(ctx context.Context, method string, msg []byte) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, rpcTimeout)
	defer cancel()
	res, err := c.call(ctx, method, msg)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, &grpcError{codeDeadlineExceeded, "the game did not answer in time"}
		}
		return nil, err
	}
	defer res.Body.Close()
	b, err := readGRPCFrame(res.Body)
	if err != nil && !errors.Is(err, io.EOF) {
		return nil, err
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, maxMessageBytes)) // trailers arrive after the body
	if s := grpcStatus(res.Trailer); s != nil {
		return nil, s
	}
	return b, err
}

// stream calls onMsg for each message until the stream ends. A clean end returns nil.
func (c *grpcClient) stream(ctx context.Context, method string, msg []byte, onMsg func([]byte) error) error {
	res, err := c.call(ctx, method, msg)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	for {
		b, err := readGRPCFrame(res.Body)
		if errors.Is(err, io.EOF) {
			return grpcStatus(res.Trailer)
		}
		if err != nil {
			if s := grpcStatus(res.Trailer); s != nil {
				return s
			}
			return err
		}
		if err := onMsg(b); err != nil {
			return err
		}
	}
}
