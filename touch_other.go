//go:build !windows

package main

import "errors"

type touchPanel struct{}

func newTouchPanel(url, dir string) *touchPanel { return &touchPanel{} }
func (p *touchPanel) open() error               { return errors.New("The touch panel needs Windows") }
func (p *touchPanel) close()                    {}
func panelProgram() bool                        { return false }
