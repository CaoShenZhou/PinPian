package main

import (
	"runtime"

	"golang.org/x/sys/windows"
)

// Ask the Windows shell to open the HTML file directly, including paths
// with spaces and non-ASCII characters. No console or command interpreter.
func openBrowser(path string) error {
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED) == nil {
		defer windows.CoUninitialize()
	}
	return windows.ShellExecute(0, windows.StringToUTF16Ptr("open"), name, nil, nil, windows.SW_SHOWNORMAL)
}
func showError(message string) {
	windows.MessageBox(0, windows.StringToUTF16Ptr(message), windows.StringToUTF16Ptr("拼片"), windows.MB_ICONERROR|windows.MB_OK)
}
