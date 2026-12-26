package main

// A small reader for the subset of proto3 that the telemetry schema uses, and a
// schema-driven protobuf decoder/encoder. Reading the .proto at run time means a
// new game release needs a new .proto file, not new code.

import (
	"encoding/binary"
	"errors"
	"fmt"
	"io/fs"
	"math"
	"sort"
	"strings"
)

type protoField struct {
	Name     string
	Num      int
	Type     string // scalar name, or the resolved full name of a message/enum
	Doc      string
	Optional bool
	Repeated bool
	msg      *protoMessage
	enum     *protoEnum
}

type protoMessage struct {
	Name   string // package-less full name, e.g. "VehicleDoorState"
	Fields []*protoField
	byNum  map[int]*protoField
}

type protoEnum struct {
	Name   string
	Prefix string
	Names  map[int]string // short names, e.g. 3 -> "DEPLOYED"
	Order  []string
	byName map[string]int
}

type schema struct {
	msgs  map[string]*protoMessage
	enums map[string]*protoEnum
}

var scalarTypes = map[string]bool{
	"double": true, "float": true, "int32": true, "int64": true, "uint32": true, "uint64": true,
	"sint32": true, "sint64": true, "fixed32": true, "fixed64": true, "sfixed32": true, "sfixed64": true,
	"bool": true, "string": true, "bytes": true,
}

func loadSchema(fsys fs.FS) (*schema, error) {
	s := &schema{msgs: map[string]*protoMessage{}, enums: map[string]*protoEnum{}}
	err := fs.WalkDir(fsys, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(p, ".proto") {
			return err
		}
		b, err := fs.ReadFile(fsys, p)
		if err != nil {
			return err
		}
		if err := (&protoParser{s: s, toks: tokenize(string(b))}).file(); err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	for _, m := range s.msgs {
		for _, f := range m.Fields {
			if scalarTypes[f.Type] {
				continue
			}
			if err := s.resolve(m, f); err != nil {
				return nil, err
			}
		}
	}
	for _, need := range []string{"TelemetryStreamResponse", "TriggerGameActionRequest", "TriggerGameActionResponse", "ListTriggerableActionsResponse"} {
		if s.msgs[need] == nil {
			return nil, fmt.Errorf("schema has no message %s", need)
		}
	}
	return s, nil
}

// resolve finds a type the way protobuf does: innermost scope first.
func (s *schema) resolve(m *protoMessage, f *protoField) error {
	name := f.Type
	if i := strings.LastIndex(name, ".v1."); i >= 0 {
		name = name[i+4:]
	}
	scope := m.Name
	for {
		full := name
		if scope != "" {
			full = scope + "." + name
		}
		if t := s.msgs[full]; t != nil {
			f.Type, f.msg = full, t
			return nil
		}
		if t := s.enums[full]; t != nil {
			f.Type, f.enum = full, t
			return nil
		}
		if scope == "" {
			return fmt.Errorf("%s.%s: unknown type %q", m.Name, f.Name, f.Type)
		}
		if i := strings.LastIndex(scope, "."); i >= 0 {
			scope = scope[:i]
		} else {
			scope = ""
		}
	}
}

type protoTok struct{ text, doc string }

func tokenize(src string) []protoTok {
	var out []protoTok
	var doc []string
	i, nl := 0, 0
	for i < len(src) {
		c := src[i]
		switch {
		case c == '\n':
			nl++
			if nl > 1 {
				doc = nil // a blank line detaches a comment
			}
			i++
		case c == ' ' || c == '\t' || c == '\r':
			i++
		case strings.HasPrefix(src[i:], "//"):
			end := strings.IndexByte(src[i:], '\n')
			if end < 0 {
				end = len(src) - i
			}
			if nl > 0 || len(out) == 0 { // not a trailing comment
				doc = append(doc, strings.TrimSpace(src[i+2:i+end]))
			}
			nl = 0
			i += end
		case strings.HasPrefix(src[i:], "/*"):
			end := strings.Index(src[i:], "*/")
			if end < 0 {
				return out
			}
			i += end + 2
		default:
			j := i
			if c == '"' {
				j++
				for j < len(src) && src[j] != '"' {
					j++
				}
				j++
			} else if isWord(c) {
				for j < len(src) && isWord(src[j]) {
					j++
				}
			} else {
				j++
			}
			j = min(j, len(src))
			out = append(out, protoTok{src[i:j], strings.Join(doc, " ")})
			doc, nl, i = nil, 0, j
		}
	}
	return out
}

func isWord(c byte) bool {
	return c == '_' || c == '.' || c == '-' || c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z'
}

type protoParser struct {
	s    *schema
	toks []protoTok
	i    int
}

func (p *protoParser) peek() string {
	if p.i < len(p.toks) {
		return p.toks[p.i].text
	}
	return ""
}
func (p *protoParser) next() protoTok {
	if p.i < len(p.toks) {
		p.i++
		return p.toks[p.i-1]
	}
	return protoTok{}
}
func (p *protoParser) expect(t string) error {
	if got := p.next().text; got != t {
		return fmt.Errorf("expected %q, got %q", t, got)
	}
	return nil
}

// skip passes over one statement or one { } block.
func (p *protoParser) skip() {
	depth := 0
	for p.i < len(p.toks) {
		switch p.next().text {
		case "{":
			depth++
		case "}":
			depth--
			if depth <= 0 {
				return
			}
		case ";":
			if depth == 0 {
				return
			}
		}
	}
}

func (p *protoParser) file() error {
	for p.i < len(p.toks) {
		var err error
		switch p.peek() {
		case "message":
			err = p.message("")
		case "enum":
			err = p.enum("")
		default:
			p.skip()
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func (p *protoParser) message(scope string) error {
	p.next()
	m := &protoMessage{Name: scope + p.next().text, byNum: map[int]*protoField{}}
	if err := p.expect("{"); err != nil {
		return err
	}
	for {
		switch p.peek() {
		case "":
			return errors.New("unexpected end of file")
		case "}":
			p.next()
			p.s.msgs[m.Name] = m
			return nil
		case ";":
			p.next()
		case "message":
			if err := p.message(m.Name + "."); err != nil {
				return err
			}
		case "enum":
			if err := p.enum(m.Name + "."); err != nil {
				return err
			}
		case "reserved", "option", "extensions":
			p.skip()
		case "oneof", "map":
			return fmt.Errorf("%s: %s is not supported", m.Name, p.peek())
		default:
			t := p.next()
			f := &protoField{Doc: t.doc}
			switch t.text {
			case "optional":
				f.Optional = true
				t = p.next()
			case "repeated":
				f.Repeated = true
				t = p.next()
			}
			f.Type, f.Name = t.text, p.next().text
			if err := p.expect("="); err != nil {
				return fmt.Errorf("%s.%s: %w", m.Name, f.Name, err)
			}
			if _, err := fmt.Sscanf(p.next().text, "%d", &f.Num); err != nil || f.Num <= 0 {
				return fmt.Errorf("%s.%s: bad field number", m.Name, f.Name)
			}
			p.skip()
			m.Fields = append(m.Fields, f)
			m.byNum[f.Num] = f
		}
	}
}

func (p *protoParser) enum(scope string) error {
	p.next()
	e := &protoEnum{Name: scope + p.next().text, Names: map[int]string{}, byName: map[string]int{}}
	if err := p.expect("{"); err != nil {
		return err
	}
	type val struct {
		name string
		num  int
	}
	var vals []val
	for p.peek() != "}" {
		switch p.peek() {
		case "":
			return errors.New("unexpected end of file")
		case "reserved", "option":
			p.skip()
			continue
		}
		v := val{name: p.next().text}
		if err := p.expect("="); err != nil {
			return err
		}
		if _, err := fmt.Sscanf(p.next().text, "%d", &v.num); err != nil {
			return err
		}
		p.skip()
		vals = append(vals, v)
	}
	p.next()
	for _, v := range vals {
		if v.num == 0 {
			e.Prefix = strings.TrimSuffix(v.name, "UNSPECIFIED")
		}
	}
	for _, v := range vals {
		short := strings.TrimPrefix(v.name, e.Prefix)
		e.Names[v.num] = short
		e.byName[short] = v.num
		e.Order = append(e.Order, short)
	}
	p.s.enums[e.Name] = e
	return nil
}

// ---------------------------------------------------------------- description for the UI

type fieldInfo struct {
	Path     string   `json:"path"`
	Type     string   `json:"type"` // number | bool | string | enum | message
	Message  string   `json:"message,omitempty"`
	Doc      string   `json:"doc,omitempty"`
	Values   []string `json:"values,omitempty"`
	Repeated bool     `json:"repeated,omitempty"` // it, or a parent, is a list
	Integer  bool     `json:"integer,omitempty"`
}

func (s *schema) describe(root string) []fieldInfo {
	var out []fieldInfo
	var walk func(m *protoMessage, prefix string, inList bool, depth int)
	walk = func(m *protoMessage, prefix string, inList bool, depth int) {
		if depth > 12 {
			return
		}
		for _, f := range m.Fields {
			fi := fieldInfo{Path: prefix + f.Name, Doc: f.Doc, Repeated: inList || f.Repeated}
			if f.Repeated {
				fi.Path += "[]"
			}
			switch {
			case f.msg != nil:
				fi.Type, fi.Message = "message", f.msg.Name
				out = append(out, fi)
				walk(f.msg, fi.Path+".", fi.Repeated, depth+1)
				continue
			case f.enum != nil:
				fi.Type, fi.Values = "enum", f.enum.Order
			case f.Type == "bool":
				fi.Type = "bool"
			case f.Type == "string" || f.Type == "bytes":
				fi.Type = "string"
			default:
				fi.Type = "number"
				fi.Integer = f.Type != "float" && f.Type != "double"
			}
			out = append(out, fi)
		}
	}
	walk(s.msgs[root], "", false, 0)
	return out
}

// ---------------------------------------------------------------- decode

var errTruncated = errors.New("truncated message")

// decode turns wire bytes into plain maps. Rules for what the UI sees:
//   - a plain field at its default is not on the wire, so it is filled in (0, false, "");
//   - an `optional` field or a sub-message that was not sent stays absent;
//   - a float the game uses for "no reading" (FLT_MAX, NaN, infinity) becomes null.
//
// Field numbers the schema does not know are reported through unknown.
func (s *schema) decode(m *protoMessage, b []byte, path string, unknown map[string]bool) (map[string]any, error) {
	out := make(map[string]any, len(m.Fields))
	if err := s.decodeInto(out, m, b, path, unknown); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *schema) decodeInto(out map[string]any, m *protoMessage, b []byte, path string, unknown map[string]bool) error {
	for _, f := range m.Fields {
		if _, ok := out[f.Name]; ok || f.Optional || (f.msg != nil && !f.Repeated) {
			continue
		}
		if f.Repeated {
			out[f.Name] = []any{}
		} else {
			out[f.Name] = f.zero()
		}
	}
	for len(b) > 0 {
		tag, n := binary.Uvarint(b)
		if n <= 0 || tag>>3 == 0 || tag>>3 > math.MaxInt32 {
			return errTruncated
		}
		b = b[n:]
		num, wire := int(tag>>3), int(tag&7)
		var raw uint64
		var data []byte
		switch wire {
		case 0:
			raw, n = binary.Uvarint(b)
			if n <= 0 {
				return errTruncated
			}
			b = b[n:]
		case 1:
			if len(b) < 8 {
				return errTruncated
			}
			raw, b = binary.LittleEndian.Uint64(b), b[8:]
		case 2:
			l, n := binary.Uvarint(b)
			if n <= 0 || l > uint64(len(b)-n) {
				return errTruncated
			}
			data, b = b[n:n+int(l)], b[n+int(l):]
		case 5:
			if len(b) < 4 {
				return errTruncated
			}
			raw, b = uint64(binary.LittleEndian.Uint32(b)), b[4:]
		default:
			return fmt.Errorf("unsupported wire type %d", wire)
		}
		f := m.byNum[num]
		if f == nil {
			if unknown != nil {
				unknown[fmt.Sprintf("%s#%d", path, num)] = true
			}
			continue
		}
		if f.msg != nil {
			if wire != 2 {
				return fmt.Errorf("%s%s: wrong wire type", path, f.Name)
			}
			sub, merge := out[f.Name].(map[string]any)
			if f.Repeated || !merge {
				sub = make(map[string]any, len(f.msg.Fields))
			}
			if err := s.decodeInto(sub, f.msg, data, path+f.Name+".", unknown); err != nil {
				return err
			}
			if f.Repeated {
				out[f.Name] = append(out[f.Name].([]any), sub)
			} else {
				out[f.Name] = sub
			}
			continue
		}
		if f.Type == "string" || f.Type == "bytes" {
			if wire != 2 {
				return fmt.Errorf("%s%s: wrong wire type", path, f.Name)
			}
			v := strings.ToValidUTF8(string(data), "\uFFFD")
			if f.Repeated {
				out[f.Name] = append(out[f.Name].([]any), v)
			} else {
				out[f.Name] = v
			}
			continue
		}
		if wire == 2 { // packed numbers
			if !f.Repeated {
				return fmt.Errorf("%s%s: wrong wire type", path, f.Name)
			}
			for len(data) > 0 {
				var v uint64
				switch f.wire() {
				case 0:
					v, n = binary.Uvarint(data)
				case 1:
					if n = 8; len(data) >= 8 {
						v = binary.LittleEndian.Uint64(data)
					}
				case 5:
					if n = 4; len(data) >= 4 {
						v = uint64(binary.LittleEndian.Uint32(data))
					}
				}
				if n <= 0 || n > len(data) {
					return errTruncated
				}
				data = data[n:]
				out[f.Name] = append(out[f.Name].([]any), f.value(v))
			}
			continue
		}
		if wire != f.wire() {
			return fmt.Errorf("%s%s: wrong wire type", path, f.Name)
		}
		if f.Repeated {
			out[f.Name] = append(out[f.Name].([]any), f.value(raw))
		} else {
			out[f.Name] = f.value(raw)
		}
	}
	return nil
}

func (f *protoField) wire() int {
	switch f.Type {
	case "double", "fixed64", "sfixed64":
		return 1
	case "float", "fixed32", "sfixed32":
		return 5
	case "string", "bytes":
		return 2
	}
	return 0
}

func (f *protoField) zero() any {
	switch f.Type {
	case "string", "bytes":
		return ""
	case "bool":
		return false
	}
	if f.enum != nil {
		return f.value(0)
	}
	return 0
}

func (f *protoField) value(raw uint64) any {
	if f.enum != nil {
		if n, ok := f.enum.Names[int(int32(raw))]; ok {
			return n
		}
		return fmt.Sprintf("UNKNOWN_%d", int32(raw))
	}
	switch f.Type {
	case "bool":
		return raw != 0
	case "float":
		v := math.Float32frombits(uint32(raw))
		if v != v || math.Abs(float64(v)) >= math.MaxFloat32 {
			return nil
		}
		return v
	case "double":
		v := math.Float64frombits(raw)
		if v != v || math.IsInf(v, 0) || math.Abs(v) >= math.MaxFloat32 {
			return nil
		}
		return v
	case "int32":
		return int32(raw)
	case "int64", "sfixed64":
		return int64(raw)
	case "sfixed32":
		return int32(uint32(raw))
	case "sint32", "sint64":
		return int64(raw>>1) ^ -int64(raw&1)
	}
	return raw
}

// ---------------------------------------------------------------- encode (requests, and the demo game)

func (s *schema) encode(m *protoMessage, v map[string]any) []byte {
	var b []byte
	fields := append([]*protoField(nil), m.Fields...)
	sort.Slice(fields, func(i, j int) bool { return fields[i].Num < fields[j].Num })
	for _, f := range fields {
		x, ok := v[f.Name]
		if !ok || x == nil {
			continue
		}
		if f.Repeated {
			for _, e := range x.([]any) {
				b = s.encodeOne(b, f, e, true)
			}
		} else {
			b = s.encodeOne(b, f, x, f.Optional)
		}
	}
	return b
}

func (s *schema) encodeOne(b []byte, f *protoField, x any, keepZero bool) []byte {
	tag := uint64(f.Num) << 3
	if f.msg != nil {
		sub := s.encode(f.msg, x.(map[string]any))
		b = binary.AppendUvarint(b, tag|2)
		b = binary.AppendUvarint(b, uint64(len(sub)))
		return append(b, sub...)
	}
	if str, ok := x.(string); ok && f.enum == nil {
		if str == "" && !keepZero {
			return b
		}
		b = binary.AppendUvarint(b, tag|2)
		b = binary.AppendUvarint(b, uint64(len(str)))
		return append(b, str...)
	}
	if f.enum != nil {
		n, ok := f.enum.byName[x.(string)]
		if !ok {
			panic("unknown enum value " + x.(string) + " for " + f.Name)
		}
		x = n
	}
	var num float64
	switch t := x.(type) {
	case bool:
		if t {
			num = 1
		}
	case int:
		num = float64(t)
	case int64:
		num = float64(t)
	case uint64:
		num = float64(t)
	case float64:
		num = t
	default:
		panic(fmt.Sprintf("cannot encode %T for %s", x, f.Name))
	}
	if num == 0 && !keepZero {
		return b
	}
	b = binary.AppendUvarint(b, tag|uint64(f.wire()))
	switch f.Type {
	case "float":
		return binary.LittleEndian.AppendUint32(b, math.Float32bits(float32(num)))
	case "double":
		return binary.LittleEndian.AppendUint64(b, math.Float64bits(num))
	}
	return binary.AppendUvarint(b, uint64(int64(num)))
}
