package main

import (
	"encoding/json"
	"syscall/js"
)

func main() {
	state := Timeline{Clips: []Clip{}}
	dispatch := js.FuncOf(func(_ js.Value, args []js.Value) any {
		var a Action
		if len(args) == 1 && json.Unmarshal([]byte(args[0].String()), &a) == nil {
			state.apply(a)
		}
		b, err := json.Marshal(state)
		if err != nil {
			return ""
		}
		return string(b)
	})
	js.Global().Set("timeline", dispatch)
	select {}
}
