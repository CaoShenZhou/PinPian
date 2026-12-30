package main

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestLaunch(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("LocalAppData", filepath.Join(home, "临时 缓存"))
	t.Setenv("XDG_CACHE_HOME", filepath.Join(home, "Cache"))
	for i := 0; i < 2; i++ {
		called := false
		err := launch(func(filename string) error {
			called = true
			b, err := os.ReadFile(filename)
			if err != nil {
				return err
			}
			if !bytes.Equal(b, html) || filepath.Ext(filename) != ".html" {
				t.Fatal("embedded content changed")
			}
			return nil
		})
		if err != nil || !called {
			t.Fatalf("launch failed %v", err)
		}
	}
}
