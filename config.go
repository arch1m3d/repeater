package main

// Settings on disk, and finding the game's passphrase on this computer.

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base32"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"io"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type config struct {
	Passphrase  string   `json:"passphrase,omitempty"` // pasted by the player; empty = found by itself
	Addr        string   `json:"addr,omitempty"`       // empty = 127.0.0.1 and the port in user.cfg
	GameFolder  string   `json:"gameFolder,omitempty"` // a channel folder such as ...\StarCitizen\LIVE
	LAN         bool     `json:"lan"`
	LANActions  bool     `json:"lanActions"`
	PairKey     string   `json:"pairKey,omitempty"`
	Devices     []string `json:"devices,omitempty"` // SHA-256 of each paired device's token
	OpenOnStart bool     `json:"openOnStart"`
	OpenDisplay bool     `json:"openDisplay"`
	OpenCockpit bool     `json:"openCockpit"`
}

type configStore struct {
	dir string
	mu  sync.Mutex
	c   config
}

func openConfig(dir string) (*configStore, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	s := &configStore{dir: dir, c: config{OpenOnStart: true}}
	b, err := os.ReadFile(filepath.Join(dir, "config.json"))
	if errors.Is(err, os.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(b, &s.c); err != nil {
		return nil, errors.New("config.json in " + dir + " is damaged: " + err.Error())
	}
	if len(s.c.PairKey) > 8 { // from an earlier version; paired devices stay paired
		s.c.PairKey = newPairKey()
	}
	return s, nil
}

func (s *configStore) get() config {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.c
	c.Devices = append([]string(nil), s.c.Devices...)
	return c
}

func (s *configStore) update(edit func(*config)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := s.c
	next.Devices = append([]string(nil), s.c.Devices...)
	edit(&next)
	b, err := json.MarshalIndent(next, "", "  ")
	if err != nil {
		return err
	}
	if err := writeFileAtomic(filepath.Join(s.dir, "config.json"), b); err != nil {
		return err
	}
	s.c = next
	return nil
}

func writeFileAtomic(path string, b []byte) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".tmp-*") // created 0600
	if err != nil {
		return err
	}
	_, err = f.Write(b)
	if err == nil {
		err = f.Sync()
	}
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = os.Rename(f.Name(), path)
	}
	if err != nil {
		os.Remove(f.Name())
	}
	return err
}

func newToken() string {
	var b [16]byte
	rand.Read(b[:])
	return strings.ToLower(base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(b[:]))
}

// newPairKey is short enough to type on a phone. Guessing is limited to ten tries a minute,
// so 40 random bits are plenty.
func newPairKey() string { return newToken()[:8] }

func hashToken(t string) string {
	h := sha256.Sum256([]byte(t))
	return hex.EncodeToString(h[:])
}

// ---------------------------------------------------------------- where the passphrase comes from

type candidate struct{ pass, source string }

// dialInfo gives the address and the passphrases to try, best first.
func (s *configStore) dialInfo() (string, []candidate) {
	c := s.get()
	var out []candidate
	add := func(pass, source string) {
		pass, err := checkPassphrase(pass)
		if err != nil || pass == "" {
			return
		}
		for _, x := range out {
			if x.pass == pass {
				return
			}
		}
		out = append(out, candidate{pass, source})
	}
	add(c.Passphrase, "pasted")
	port := ""
	for _, root := range gameRoots(c.GameFolder) {
		name := filepath.Base(root)
		cfg := readUserCfg(filepath.Join(root, "user.cfg"))
		add(cfg["server.game.telemetry.passphrase"], name+" user.cfg")
		if n, err := strconv.Atoi(cfg["grpc.client.server.port"]); err == nil && n >= 1024 && n <= 65535 && port == "" {
			port = strconv.Itoa(n)
		}
		for _, f := range profileFiles(root) {
			add(profilePassphrase(f), name+" player profile")
		}
	}
	addr := c.Addr
	if addr == "" {
		if port == "" {
			port = "2942"
		}
		addr = net.JoinHostPort("127.0.0.1", port)
	}
	if len(out) == 0 {
		out = []candidate{{"", ""}} // still dial, to tell "not running" from "needs a passphrase"
	}
	return addr, out
}

var rootCache struct {
	sync.Mutex
	at    time.Time
	roots []string
}

// gameRoots lists the channel folders (LIVE, PTU, ...) of the usual install places on every drive.
func gameRoots(chosen string) []string {
	if chosen != "" {
		if isDir(filepath.Join(chosen, "LIVE")) || isDir(filepath.Join(chosen, "PTU")) {
			return channelsIn(chosen)
		}
		return []string{chosen}
	}
	if runtime.GOOS != "windows" {
		return nil
	}
	rootCache.Lock()
	defer rootCache.Unlock()
	if time.Since(rootCache.at) < time.Minute && rootCache.at.Unix() > 0 {
		return rootCache.roots
	}
	var out []string
	for d := 'C'; d <= 'Z'; d++ {
		drive := string(d) + `:\`
		if !isDir(drive) {
			continue
		}
		for _, p := range []string{
			`Program Files\Roberts Space Industries\StarCitizen`,
			`Roberts Space Industries\StarCitizen`,
			`Games\Roberts Space Industries\StarCitizen`,
			`Program Files (x86)\Roberts Space Industries\StarCitizen`,
			`StarCitizen`,
			`Games\StarCitizen`,
		} {
			out = append(out, channelsIn(drive+p)...)
		}
	}
	rootCache.roots, rootCache.at = out, time.Now()
	return out
}

func channelsIn(dir string) []string {
	var out []string
	for _, ch := range []string{"LIVE", "HOTFIX", "PTU", "EPTU", "TECH-PREVIEW"} {
		if p := filepath.Join(dir, ch); isDir(p) {
			out = append(out, p)
		}
	}
	return out
}

func isDir(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

// readUserCfg reads "name = value" lines; names are not case-sensitive.
func readUserCfg(path string) map[string]string {
	out := map[string]string{}
	b, err := os.ReadFile(path)
	if err != nil || len(b) > 1<<20 {
		return out
	}
	for _, line := range strings.Split(strings.TrimPrefix(string(b), "\uFEFF"), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, ";") || strings.HasPrefix(line, "--") || strings.HasPrefix(line, "//") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		v = strings.TrimSpace(v)
		if len(v) >= 2 && v[0] == '"' && v[len(v)-1] == '"' {
			v = v[1 : len(v)-1]
		}
		out[strings.ToLower(strings.TrimSpace(k))] = v
	}
	return out
}

// profileFiles lists each client's default profile, newest first. Same place StarDeck reads.
func profileFiles(root string) []string {
	clients := child(child(root, "USER"), "Client")
	if clients == "" {
		return nil
	}
	entries, _ := os.ReadDir(clients)
	type hit struct {
		path string
		mod  time.Time
	}
	var hits []hit
	for _, e := range entries {
		f := child(child(child(filepath.Join(clients, e.Name()), "Profiles"), "default"), "attributes.xml")
		if st, err := os.Stat(f); f != "" && err == nil && !st.IsDir() {
			hits = append(hits, hit{f, st.ModTime()})
		}
	}
	sort.Slice(hits, func(i, j int) bool { return hits[i].mod.After(hits[j].mod) })
	var out []string
	for _, h := range hits {
		out = append(out, h.path)
	}
	return out
}

func child(dir, name string) string {
	if dir == "" {
		return ""
	}
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		if strings.EqualFold(e.Name(), name) {
			return filepath.Join(dir, e.Name())
		}
	}
	return ""
}

// profilePassphrase reads <Attr name="GameTelemetryPassphrase" value="..."/>.
func profilePassphrase(path string) string {
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	dec := xml.NewDecoder(io.LimitReader(f, 8<<20))
	dec.Strict = false
	dec.CharsetReader = func(_ string, in io.Reader) (io.Reader, error) { return in, nil }
	for {
		t, err := dec.Token()
		if err != nil {
			return ""
		}
		el, ok := t.(xml.StartElement)
		if !ok || el.Name.Local != "Attr" {
			continue
		}
		var name, value string
		for _, a := range el.Attr {
			switch a.Name.Local {
			case "name":
				name = a.Value
			case "value":
				value = a.Value
			}
		}
		if name == "GameTelemetryPassphrase" {
			return value
		}
	}
}
