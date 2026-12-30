//go:build !windows

package main

type touchPanel struct{}

func newTouchPanel(url, dir string, hub *touchHub) *touchPanel { return &touchPanel{} }
func (p *touchPanel) open() error                              { return errPanelSystem }
func (p *touchPanel) close()                                   {}
