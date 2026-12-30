package main

import (
	"bytes"
	_ "embed"
	"fmt"
	"os"
	"path/filepath"
)

//go:embed editor.html
var html []byte

func launch(openPage func(string) error) error {
	root, err := os.UserCacheDir()
	if err != nil {
		return err
	}
	dir := filepath.Join(root, "local.pinpian.offline")
	if err = os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, "page-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(html)
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	path := filepath.Join(dir, "拼片.html")
	if err = os.Rename(f.Name(), path); err != nil {
		return err
	}
	return openPage(path)
}

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--self-test" {
		err := launch(func(path string) error {
			data, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			if len(data) == 0 || !bytes.Equal(data, html) {
				return fmt.Errorf("embedded page mismatch")
			}
			return nil
		})
		if err != nil {
			os.Exit(1)
		}
		return
	}
	if err := launch(openBrowser); err != nil {
		showError(fmt.Sprintf("无法启动拼片。请用 Chrome 或 Edge 直接打开压缩包中的离线 HTML 文件。\n\n%s", err))
		os.Exit(1)
	}
}
