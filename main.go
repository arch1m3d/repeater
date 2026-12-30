// Repeater: an unofficial second screen for Star Citizen.
//
// It reads the game's own telemetry service (Star Citizen SDK, gRPC on 127.0.0.1:2942)
// and serves a dashboard you can lay out yourself. Standard library only.
package main

import (
	"context"
	"embed"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strconv"
	"time"
)

const version = "1.2.2"

//go:embed all:web
var webFiles embed.FS

//go:embed proto
var protoFiles embed.FS

func main() {
	if panelProgram() {
		return
	}
	// Windows takes these from the registry, where other programs sometimes leave wrong ones,
	// and a script with the wrong type does not run.
	for ext, t := range map[string]string{
		".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
		".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2",
		".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8",
	} {
		_ = mime.AddExtensionType(ext, t)
	}
	port := flag.Int("port", 8742, "port of the dashboard")
	data := flag.String("data", "", "folder for settings and layouts (default: your user profile)")
	protoDir := flag.String("proto", "", "folder with newer .proto files from the Star Citizen SDK")
	webDir := flag.String("web", "", "serve the page from this folder instead of the built-in copy")
	demo := flag.Bool("demo", false, "start with the simulated flight")
	noOpen := flag.Bool("no-open", false, "do not open the browser")
	fake := flag.String("fake-game", "", "only run the simulated game on this address, for example 127.0.0.1:2942")
	fakePass := flag.String("fake-passphrase", "test", "passphrase of the simulated game")
	flag.Parse()

	if err := run(*port, *data, *protoDir, *webDir, *demo, *noOpen, *fake, *fakePass); err != nil {
		fmt.Fprintln(os.Stderr, "\nRepeater stopped:", err)
		if runtime.GOOS == "windows" { // keep the window open so the message can be read
			fmt.Fprintln(os.Stderr, "Press Enter to close.")
			fmt.Scanln()
		}
		os.Exit(1)
	}
}

func run(port int, data, protoDir, webDir string, demo, noOpen bool, fake, fakePass string) error {
	if port < 1 || port > 65535 {
		return errors.New("the port must be between 1 and 65535")
	}
	var pfs fs.FS
	pfs, _ = fs.Sub(protoFiles, "proto")
	if protoDir != "" {
		pfs = os.DirFS(protoDir)
	}
	sch, err := loadSchema(pfs)
	if err != nil {
		return fmt.Errorf("the telemetry schema could not be read: %w", err)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	if fake != "" {
		g, err := startFakeGame(sch, fake, fakePass)
		if err != nil {
			return err
		}
		fmt.Println("Simulated game on", g.addr, "with passphrase", strconv.Quote(fakePass))
		<-ctx.Done()
		return nil
	}

	url := "http://127.0.0.1:" + strconv.Itoa(port) + "/"
	ln, err := net.Listen("tcp4", "127.0.0.1:"+strconv.Itoa(port))
	if err != nil {
		if alreadyRunning(url) {
			fmt.Println("Repeater is already running. Opening", url)
			if !noOpen {
				openBrowser(url)
			}
			return nil
		}
		return fmt.Errorf("port %d is taken by another program; start with -port 8750: %w", port, err)
	}

	if data == "" {
		base, err := os.UserConfigDir()
		if err != nil {
			return err
		}
		data = filepath.Join(base, "Repeater")
	}
	cfg, err := openConfig(data)
	if err != nil {
		return err
	}
	layout, err := openLayout(data)
	if err != nil {
		return err
	}
	var web fs.FS
	web, _ = fs.Sub(webFiles, "web")
	if webDir != "" {
		web = os.DirFS(webDir)
	}
	link := newGameLink(sch, cfg)
	link.wantDemo = demo
	srv := newServer(link, cfg, layout, sch.describe("TelemetryStreamResponse"), web, port)
	srv.applyLAN()
	go link.run(ctx)
	go srv.followNetwork(ctx)

	fmt.Println("Repeater", version, "- an unofficial second screen for Star Citizen")
	fmt.Println()
	fmt.Println("  Dashboard ", url)
	fmt.Println("  Display   ", url+"display.html")
	fmt.Println("  Cockpit   ", url+"cockpit.html")
	fmt.Println("  Settings  ", data)
	fmt.Println()
	fmt.Println("Keep this window open while you play. Close it to stop.")
	if !noOpen && cfg.get().OpenOnStart {
		openBrowser(url)
	}
	if !noOpen && cfg.get().OpenDisplay {
		openBrowser(url + "display.html")
	}
	if !noOpen && cfg.get().OpenCockpit {
		go func() { // on the long touch screen if there is one, else as a page
			if err := srv.panel.open(); err != nil {
				fmt.Println(err.Error() + ". The cockpit opens in the browser.")
				openBrowser(url + "cockpit.html")
			}
		}()
	}
	if err := srv.serve(ctx, ln); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func alreadyRunning(url string) bool {
	c := http.Client{Timeout: 2 * time.Second}
	r, err := c.Get(url + "api/me")
	if err != nil {
		return false
	}
	defer r.Body.Close()
	return r.StatusCode == 200 && r.Header.Get("Content-Security-Policy") != ""
}

func openBrowser(url string) {
	switch runtime.GOOS {
	case "windows":
		_ = exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	case "darwin":
		_ = exec.Command("open", url).Start()
	default:
		_ = exec.Command("xdg-open", url).Start()
	}
}
