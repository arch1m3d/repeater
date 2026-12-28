//go:build ignore

// icon packs assets/icon.ico into icon_windows_amd64.syso, an object file that the Go linker adds to
// the Windows program by itself. Run it after changing the icon: go run scripts/icon.go
package main

import (
	"bytes"
	"encoding/binary"
	"log"
	"os"
)

var le = binary.LittleEndian

const (
	rtIcon, rtGroupIcon = 3, 14
	english             = 0x409
	groupID             = 1 // Explorer shows the first icon group
)

// dir writes one resource directory table. Each entry is an ID and an offset.
func dir(b *bytes.Buffer, entries ...[2]uint32) {
	b.Write(make([]byte, 12))
	binary.Write(b, le, [2]uint16{0, uint16(len(entries))})
	binary.Write(b, le, entries)
}

func main() {
	ico, err := os.ReadFile("assets/icon.ico")
	if err != nil {
		log.Fatal(err)
	}
	n := int(le.Uint16(ico[4:]))
	group := append([]byte{}, ico[:6]...)
	var data [][]byte
	for i := range n {
		e := ico[6+16*i:][:16]
		size, off := le.Uint32(e[8:]), le.Uint32(e[12:])
		data = append(data, ico[off:off+size])
		group = le.AppendUint16(append(group, e[:12]...), uint16(i+1)) // the ID takes the place of the offset
	}
	data = append(data, group) // the group comes last

	// The tree has three levels: type, ID, language. Then one description and the bytes of each resource.
	const sub = 1 << 31
	const table, entry = 16, 8
	idIcons := uint32(table + 2*entry)
	idGroup := idIcons + table + uint32(n)*entry
	langs := idGroup + table + entry
	descs := langs + uint32(n+1)*(table+entry)
	at := descs + uint32(n+1)*16

	var sec bytes.Buffer
	dir(&sec, [2]uint32{rtIcon, sub | idIcons}, [2]uint32{rtGroupIcon, sub | idGroup})
	var icons [][2]uint32
	for i := range n {
		icons = append(icons, [2]uint32{uint32(i + 1), sub | (langs + uint32(i)*(table+entry))})
	}
	dir(&sec, icons...)
	dir(&sec, [2]uint32{groupID, sub | (langs + uint32(n)*(table+entry))})
	for i := range data {
		dir(&sec, [2]uint32{english, descs + uint32(i)*16})
	}
	var blob bytes.Buffer
	var relocs []uint32
	for i, d := range data {
		relocs = append(relocs, descs+uint32(i)*16)
		binary.Write(&sec, le, [4]uint32{at + uint32(blob.Len()), uint32(len(d))})
		blob.Write(d)
		blob.Write(make([]byte, (8-blob.Len()%8)%8))
	}
	sec.Write(blob.Bytes())

	const header = 20 + 40
	var out bytes.Buffer
	relocAt := uint32(header + sec.Len())
	symAt := relocAt + uint32(len(relocs))*10
	binary.Write(&out, le, struct {
		Machine, Sections uint16
		Time, SymAt, Syms uint32
		Opt, Flags        uint16
	}{0x8664, 1, 0, symAt, 1, 0, 0})
	out.WriteString(".rsrc\x00\x00\x00")
	binary.Write(&out, le, struct {
		VSize, VAddr, Size, At, RelocAt, LineAt uint32
		Relocs, Lines                           uint16
		Flags                                   uint32
	}{0, 0, uint32(sec.Len()), header, relocAt, 0, uint16(len(relocs)), 0, 0x40000040}) // data, read only
	out.Write(sec.Bytes())
	for _, r := range relocs {
		binary.Write(&out, le, struct {
			At, Sym uint32
			Type    uint16
		}{r, 0, 3}) // the address relative to the start of the program
	}
	out.WriteString(".rsrc\x00\x00\x00")
	binary.Write(&out, le, struct {
		Value         uint32
		Section, Type uint16
		Class, Aux    uint8
	}{0, 1, 0, 3, 0})
	binary.Write(&out, le, uint32(4)) // an empty string table
	if err := os.WriteFile("icon_windows_amd64.syso", out.Bytes(), 0o644); err != nil {
		log.Fatal(err)
	}
}
