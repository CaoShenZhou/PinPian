package main

import (
	"math"
	"testing"
)

func TestTimeline(t *testing.T) {
	var s Timeline
	s.apply(Action{Op: "add", Clips: []Clip{
		{ID: 1, Duration: 6, Width: 3840, Height: 2160}, {ID: 2, Duration: 3, Width: 480, Height: 720}, {ID: 3, Duration: 1, Width: 480, Height: 720},
	}})
	if s.Selected != 1 || s.Width != 720 || s.Height != 1280 || s.Duration != 10 {
		t.Fatal(s)
	}
	s.apply(Action{Op: "trim", ID: 1, Start: "1.25", End: "5"})
	s.apply(Action{Op: "batch", ID: 1})
	if s.Short != 1 || s.Skipped != 1 || s.Duration != 6.5 || s.Clips[2].Segments[0].Offset != 5.5 {
		t.Fatal(s)
	}
	s.apply(Action{Op: "down", ID: 1})
	if s.Width != 720 || s.Clips[1].ID != 1 || s.Clips[1].Segments[0].Offset != 1.75 {
		t.Fatal(s)
	}
	s.apply(Action{Op: "trim", ID: 1, Start: "9", End: "1"})
	if s.Invalid != 1 {
		t.Fatal(s)
	}
	s.apply(Action{Op: "remove", ID: 1})
	if s.Selected != 3 || s.Invalid != 0 || math.Abs(s.Duration-2.75) > 1e-5 {
		t.Fatal(s)
	}
	s.apply(Action{Op: "clear"})
	if len(s.Clips) != 0 || s.Selected != 0 {
		t.Fatal(s)
	}
}

func TestExportLimits(t *testing.T) {
	for _, d := range []float64{4.999, 5, 5.001, 60, 120, 300, 599.999, 600, 600.001} {
		var s Timeline
		s.apply(Action{Op: "add", Clips: []Clip{{ID: 1, Duration: d, Width: 1024, Height: 320}}})
		valid := d >= 5 && d <= 600
		if (s.ExportError == "") != valid {
			t.Fatal(d, s)
		}
		if valid && (s.VideoRate < 516000 || s.AudioRate < 64000 || s.FPS < 20 || s.Width != 720 || s.Height != 1280 || float64(s.VideoRate+s.AudioRate)*d/8 > 92_000_000) {
			t.Fatal(d, s)
		}
	}
	var s Timeline
	s.apply(Action{Op: "add", Clips: []Clip{{ID: 1, Duration: 3, Width: 1080, Height: 1920}, {ID: 2, Duration: 2, Width: 1920, Height: 1080}}})
	if s.ExportError != "" {
		t.Fatal(s)
	}
	s.apply(Action{Op: "trim", ID: 1, Start: "1", End: "3"})
	if s.ExportError == "" {
		t.Fatal(s)
	}
}

func TestMultipleSegments(t *testing.T) {
	var s Timeline
	s.apply(Action{Op: "add", Clips: []Clip{{ID: 1, Duration: 30, Width: 640, Height: 480}, {ID: 2, Duration: 12, Width: 480, Height: 720}, {ID: 3, Duration: 1, Width: 480, Height: 720}}})
	act := func(op string) { s.apply(Action{ID: 1, Op: op}) }
	trim := func(a, b string) { s.apply(Action{ID: 1, Op: "trim", Start: a, End: b}) }
	trim("2", "5")
	act("append")
	if s.Clips[0].Segments[1].Start != "5" || s.Count != 4 {
		t.Fatal(s)
	}
	trim("10", "15")
	act("append")
	trim("21", "24")
	act("earlier")
	c := s.Clips[0]
	if c.Active != 1 || c.Segments[1].In != 21 || c.Segments[2].Offset != 6 || c.Overlap || s.Duration != 24 {
		t.Fatal(s)
	}
	act("batch")
	if s.Short != 1 || s.Omitted != 4 || s.Skipped != 1 || s.Count != 6 || s.Duration != 17 {
		t.Fatal(s)
	}
	if s.Clips[1].Segments[1].End != "12" || s.Clips[2].Length != 1 {
		t.Fatal(s)
	}
	trim("3", "6")
	if !s.Clips[0].Overlap || s.Clips[1].Segments[0].In != 2 {
		t.Fatal(s)
	}
	trim("9", "2")
	act("append")
	if s.Invalid != 1 || s.Count != 6 || s.ExportError == "" {
		t.Fatal(s)
	}
	act("deletePart")
	if s.Invalid != 0 || s.Clips[0].Overlap || s.Clips[0].Active != 1 || s.Duration != 14 {
		t.Fatal(s)
	}
	act("deletePart")
	act("deletePart")
	if len(s.Clips[0].Segments) != 1 || s.Count != 4 {
		t.Fatal(s)
	}
}

func TestOneSourceMultipleCuts(t *testing.T) {
	var s Timeline
	s.apply(Action{Op: "add", Clips: []Clip{{ID: 4, Duration: 900, Width: 640, Height: 480}}})
	s.apply(Action{ID: 4, Op: "trim", Start: "1.5", End: "4"})
	s.apply(Action{ID: 4, Op: "append"})
	if s.ExportError == "" {
		t.Fatal(s)
	}
	s.apply(Action{ID: 4, Op: "trim", Start: "700", End: "702.5"})
	if s.Duration != 5 || s.ExportError != "" || s.Count != 2 || len(s.Clips) != 1 {
		t.Fatal(s)
	}
	s.apply(Action{ID: 4, Op: "part", Index: 0})
	s.apply(Action{ID: 4, Op: "later"})
	if s.Clips[0].Active != 1 || s.Clips[0].Segments[0].In != 700 {
		t.Fatal(s)
	}
}

func TestTimeInput(t *testing.T) {
	for text, want := range map[string]float64{
		"0": 0, "12.5": 12.5, " .25 ": .25, "1:05": 65, "01:15.5": 75.5,
		"1:02:03.125": 3723.125, " 00：01：03，25 ": 63.25, "72:00": 4320,
	} {
		if got := number(text); got != want {
			t.Errorf("%q got %v, want %v", text, got, want)
		}
	}
	for _, text := range []string{"", ".", "-1", "1e3", "1:", ":01", "1:5", "01:60", "1:60:00", "1:2.5:00", "1.5:03", "00:00:00:00", "x", "00:1a"} {
		if number(text) >= 0 {
			t.Errorf("accepted %q", text)
		}
	}
}

func TestClockRanges(t *testing.T) {
	var s Timeline
	s.apply(Action{Op: "add", Clips: []Clip{{ID: 1, Duration: 3800, Width: 640, Height: 480}, {ID: 2, Duration: 75, Width: 640, Height: 480}}})
	s.apply(Action{Op: "trim", ID: 1, Start: "01:10.5", End: "01:16"})
	s.apply(Action{Op: "append", ID: 1})
	s.apply(Action{Op: "trim", ID: 1, Start: "1:00:01", End: "1:00:03"})
	s.apply(Action{Op: "batch", ID: 1})
	if s.Invalid != 0 || s.Short != 1 || s.Omitted != 1 || s.Duration != 12 || s.Clips[1].Segments[0].Out != 75 {
		t.Fatal(s)
	}
}

func TestSegmentSpeed(t *testing.T) {
	var s Timeline
	s.apply(Action{Op: "add", Clips: []Clip{{ID: 1, Duration: 30, Width: 640, Height: 480}, {ID: 2, Duration: 12, Width: 640, Height: 480}}})
	speed := func(rate string) { s.apply(Action{Op: "speed", ID: 1, Rate: rate}) }
	speed("2")
	s.apply(Action{Op: "trim", ID: 1, Start: "5", End: "11"})
	s.apply(Action{Op: "append", ID: 1})
	if s.Clips[0].Segments[1].Speed != 1 || s.Clips[0].Segments[1].Offset != 3 {
		t.Fatal(s)
	}
	s.apply(Action{Op: "trim", ID: 1, Start: "11", End: "15"})
	speed("0.5")
	if s.Duration != 23 || s.Clips[1].Segments[0].Offset != 11 || s.ExportError != "" {
		t.Fatal(s)
	}
	s.apply(Action{Op: "earlier", ID: 1})
	s.apply(Action{Op: "batch", ID: 1})
	if s.Short != 1 || s.Duration != 16 || s.Clips[1].Segments[0].Speed != 0.5 || s.Clips[1].Segments[1].Offset != 13 {
		t.Fatal(s)
	}
	for _, rate := range []string{"", "0", "-1", "0.24", "4.01", "NaN", "1:02"} {
		speed(rate)
		if s.Invalid != 1 || s.ExportError == "" {
			t.Fatal(rate, s)
		}
	}
	speed("1,25")
	if s.Invalid != 0 || s.Duration != 11.2 {
		t.Fatal(s)
	}
	s.apply(Action{Op: "reset", ID: 1})
	if s.Clips[0].Segments[0].Speed != 1 || s.Clips[0].Segments[1].Speed != 2 {
		t.Fatal(s)
	}
}

func TestSpeedLimits(t *testing.T) {
	var s Timeline
	s.apply(Action{Op: "add", Clips: []Clip{{ID: 1, Duration: 150, Width: 720, Height: 1280}}})
	s.apply(Action{Op: "speed", ID: 1, Rate: "0.25"})
	if s.Duration != 600 || s.ExportError != "" {
		t.Fatal(s)
	}
	s.apply(Action{Op: "trim", ID: 1, Start: "0", End: "19"})
	s.apply(Action{Op: "speed", ID: 1, Rate: "4"})
	if s.Duration != 4.75 || s.ExportError == "" {
		t.Fatal(s)
	}
}

func TestStickerEdits(t *testing.T) {
	var s Timeline
	s.apply(Action{Op: "add", Clips: []Clip{{ID: 1, Duration: 12, Width: 720, Height: 1280}, {ID: 2, Duration: 4, Width: 720, Height: 1280}}})
	star := Sticker{Image: 3, X: .4, Y: .6, Size: 30, To: 5, Delay: .2, Duration: 1, Ease: "smooth"}
	s.apply(Action{ID: 1, Op: "stickers", Stickers: []Sticker{star}})
	s.apply(Action{ID: 1, Op: "trim", Start: "1", End: "8"})
	s.apply(Action{ID: 1, Op: "speed", Rate: "2"})
	s.apply(Action{ID: 1, Op: "append"})
	s.apply(Action{ID: 1, Op: "earlier"})
	s.apply(Action{ID: 1, Op: "batch"})
	for _, clip := range s.Clips {
		last := clip.Segments[len(clip.Segments)-1]
		if len(last.Stickers) != 1 || last.Stickers[0] != star || last.Speed != 2 {
			t.Fatal(clip)
		}
	}
	if len(s.Clips[0].Segments[0].Stickers) != 0 {
		t.Fatal(s)
	}
	s.apply(Action{ID: 1, Op: "part", Index: 1})
	s.apply(Action{ID: 1, Op: "reset"})
	if s.Clips[0].Segments[1].Stickers[0] != star {
		t.Fatal(s)
	}
	s.apply(Action{ID: 1, Op: "stickers"})
	if len(s.Clips[0].Segments[1].Stickers) != 0 || s.Clips[1].Segments[0].Stickers[0] != star {
		t.Fatal(s)
	}
}

func TestCropFollowsSegment(t *testing.T) {
	var s Timeline
	s.apply(Action{Op: "add", Clips: []Clip{
		{ID: 1, Duration: 6, Width: 1920, Height: 1080},
		{ID: 2, Duration: 6, Width: 720, Height: 1280},
	}})
	want := Crop{Left: 25, Top: 100, Right: 700, Bottom: 640}
	s.apply(Action{Op: "crop", ID: 1, Crop: &want})
	if s.Width != 720 || s.Height != 1280 || s.Duration != 12 || s.ExportError != "" {
		t.Fatal(s)
	}
	s.apply(Action{Op: "append", ID: 1})
	s.apply(Action{Op: "earlier", ID: 1})
	s.apply(Action{Op: "batch", ID: 1})
	for _, clip := range s.Clips {
		if clip.Segments[0].Crop != nil || *clip.Segments[1].Crop != want {
			t.Fatal(clip)
		}
	}
	s.apply(Action{Op: "part", ID: 1, Index: 1})
	s.apply(Action{Op: "reset", ID: 1})
	if *s.Clips[0].Segments[1].Crop != want {
		t.Fatal("time reset changed crop")
	}
	s.apply(Action{Op: "crop", ID: 1})
	if s.Clips[0].Segments[1].Crop != nil || *s.Clips[1].Segments[1].Crop != want {
		t.Fatal("removing a crop changed other edits")
	}
}
