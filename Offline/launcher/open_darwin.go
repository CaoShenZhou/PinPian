package main

import (
	"fmt"
	"os"
	"os/exec"
)

func openBrowser(path string) error {
	fmt.Printf("拼片 · 本机离线版\n页面保存在 %s\n", path)
	cmd := exec.Command("/usr/bin/open", path)
	cmd.Stderr = os.Stderr
	if err := cmd.Run(); err != nil {
		return err
	}
	fmt.Println("已交给默认浏览器打开，可关闭此终端窗口。")
	return nil
}

func showError(message string) {
	fmt.Fprintln(os.Stderr, message)
	fmt.Println("按回车退出")
	fmt.Scanln()
}
