package main

import (
	"math"
	"slices"
	"strconv"
	"strings"
)

// Animation times are in output seconds. Zero cycles repeats until the cut ends.
type StickerTiming struct {
	Visible, Hidden, FadeIn, FadeOut float64
	Rise, Fall, Gap, Rest            float64
	Double                           bool
	Cycles                           int
}

// Image references a local bitmap kept in the browser, never the file path.
type Sticker struct {
	Motion                          *StickerTiming `json:"Motion,omitempty"`
	Image                           int
	X, Y, Size, To, Delay, Duration float64
	Ease                            string
}

// The retained region uses fixed output pixels, independent of source dimensions.
type Crop struct {
	Left, Top, Right, Bottom int
}

type Segment struct {
	Crop             *Crop `json:"Crop,omitempty"`
	Stickers         []Sticker
	Start, End, Rate string
	Speed, Length    float64
	In, Out, Offset  float64
	Error            string
}

type Clip struct {
	ID            int
	Name          string
	Width, Height int
	Duration      float64
	Segments      []Segment
	Active        int
	Length        float64
	Invalid       int
	Overlap       bool
}

type Timeline struct {
	Clips                                   []Clip
	Selected                                int
	Width, Height                           int
	Duration                                float64
	Invalid, Short, Skipped, Omitted, Count int
	ExportError                             string
	VideoRate, AudioRate, FPS, MaxBytes     int
}
type Action struct {
	Crop             *Crop
	Stickers         []Sticker
	Op               string
	ID, Index        int
	Start, End, Rate string
	Clips            []Clip
}

var timePunctuation = strings.NewReplacer(",", ".", "。", ".", "，", ".", "：", ":")

// Accept seconds or a clock time (m:ss or h:mm:ss with optional fractional seconds).
func number(text string) float64 {
	fields := strings.Split(timePunctuation.Replace(strings.TrimSpace(text)), ":")
	if len(fields) > 3 {
		return -1
	}
	total := 0.
	for i, field := range fields {
		whole, _, decimal := strings.Cut(field, ".")
		if (i < len(fields)-1 && decimal) || (i > 0 && len(whole) != 2) {
			return -1
		}
		v := secondsField(field)
		if v < 0 || (i > 0 && v >= 60) {
			return -1
		}
		total = total*60 + v
		if math.IsInf(total, 0) {
			return -1
		}
	}
	return total
}

func secondsField(text string) float64 {
	for _, r := range text {
		if r != '.' && (r < '0' || r > '9') {
			return -1
		}
	}
	v, err := strconv.ParseFloat(text, 64)
	if err != nil || math.IsInf(v, 0) || math.IsNaN(v) {
		return -1
	}
	return v
}
func display(n float64) string      { return strconv.FormatFloat(math.Round(n*1000)/1000, 'f', -1, 64) }
func interval(a, b float64) Segment { return Segment{Start: display(a), End: display(b), Rate: "1"} }
func (p *Segment) validate(duration float64) {
	p.In, p.Out = number(p.Start), number(p.End)
	p.Speed = secondsField(timePunctuation.Replace(strings.TrimSpace(p.Rate)))
	p.Length = 0
	if p.Out == math.Round(duration*1000)/1000 {
		p.Out = duration
	}
	switch {
	case p.In < 0 || p.Out < 0:
		p.Error = "请填写秒数（如 12.5）或时间（如 01:12.5、1:02:03）"
	case p.In >= duration || p.Out > duration:
		p.Error = "超出原视频长度（" + display(duration) + " 秒）"
	case p.Out-p.In < 0.001:
		p.Error = "结束时间应晚于开始时间"
	case p.Speed < 0.25 || p.Speed > 4:
		p.Error = "倍速请输入 0.25 到 4 之间的数字"
	default:
		p.Length = (p.Out - p.In) / p.Speed
		p.Error = ""
	}
}

// Timeline order is independent of source time. Sorting this copy only helps
// locate unused ranges and report overlap without rearranging the edit.
func (c *Clip) gaps() []Segment {
	sorted := slices.Clone(c.Segments)
	slices.SortStableFunc(sorted, func(a, b Segment) int {
		if a.In < b.In {
			return -1
		}
		if a.In > b.In {
			return 1
		}
		return 0
	})
	gaps := []Segment{}
	c.Overlap = false
	cursor := 0.
	for _, part := range sorted {
		if part.Error != "" {
			continue
		}
		if part.In < cursor {
			c.Overlap = true
		}
		if part.In-cursor >= 1./30 {
			gaps = append(gaps, interval(cursor, part.In))
		}
		cursor = max(cursor, part.Out)
	}
	if c.Duration-cursor >= 1./30 {
		gaps = append(gaps, interval(cursor, c.Duration))
	}
	return gaps
}

func (c *Clip) appendPart() {
	gaps := c.gaps()
	next := interval(0, c.Duration)
	if len(gaps) > 0 {
		next = gaps[0]
		for _, g := range gaps {
			if number(g.Start)+.0005 >= c.Segments[c.Active].Out {
				next = g
				break
			}
		}
	}
	c.Segments = append(c.Segments, next)
	c.Active = len(c.Segments) - 1
}

// Copy the entire ordered selection. If none of it fits the destination,
// preserve that video's previous edits instead of removing it from the project.
func (s *Timeline) applyBatch(src Clip) {
	if src.Invalid != 0 {
		return
	}
	for i := range s.Clips {
		dst := &s.Clips[i]
		if dst.ID == src.ID {
			continue
		}
		parts := make([]Segment, 0, len(src.Segments))
		for _, p := range src.Segments {
			if dst.Duration-p.In < .001 {
				s.Omitted++
				continue
			}
			part := Segment{Start: p.Start, End: p.End, Rate: p.Rate, Crop: p.Crop, Stickers: slices.Clone(p.Stickers)}
			if dst.Duration < p.Out {
				s.Short++
				part.End = display(dst.Duration)
			}
			parts = append(parts, part)
		}
		if len(parts) == 0 {
			s.Skipped++
			continue
		}
		dst.Segments = parts
		dst.Active = 0
	}
}
func (s *Timeline) apply(a Action) {
	s.Short, s.Skipped, s.Omitted = 0, 0, 0
	idx := slices.IndexFunc(s.Clips, func(c Clip) bool { return c.ID == a.ID })
	switch a.Op {
	case "add":
		for _, c := range a.Clips {
			if c.Duration < .001 || c.Width <= 0 || c.Height <= 0 || c.ID <= 0 {
				continue
			}
			c.Active = 0
			c.Segments = []Segment{interval(0, c.Duration)}
			s.Clips = append(s.Clips, c)
			if s.Selected == 0 {
				s.Selected = c.ID
			}
		}
	case "clear":
		s.Clips = []Clip{}
		s.Selected = 0
	default:
		if idx < 0 {
			return
		}
		c := &s.Clips[idx]
		n := len(c.Segments)
		switch a.Op {
		case "select":
			s.Selected = c.ID
		case "up", "down":
			to := idx - 1
			if a.Op == "down" {
				to = idx + 1
			}
			if to >= 0 && to < len(s.Clips) {
				s.Clips[idx], s.Clips[to] = s.Clips[to], s.Clips[idx]
			}
		case "remove":
			s.Clips = slices.Delete(s.Clips, idx, idx+1)
			if s.Selected == a.ID {
				s.Selected = 0
				if len(s.Clips) > 0 {
					s.Selected = s.Clips[min(idx, len(s.Clips)-1)].ID
				}
			}
		case "part":
			if a.Index >= 0 && a.Index < n {
				c.Active = a.Index
			}
		case "append":
			if c.Invalid == 0 {
				c.appendPart()
			}
		case "earlier", "later":
			to := c.Active - 1
			if a.Op == "later" {
				to = c.Active + 1
			}
			if to >= 0 && to < n {
				c.Segments[c.Active], c.Segments[to] = c.Segments[to], c.Segments[c.Active]
				c.Active = to
			}
		case "deletePart":
			if n > 1 {
				c.Segments = slices.Delete(c.Segments, c.Active, c.Active+1)
				c.Active = min(c.Active, n-2)
			}
		case "trim":
			c.Segments[c.Active].Start = a.Start
			c.Segments[c.Active].End = a.End
		case "speed":
			c.Segments[c.Active].Rate = a.Rate
		case "crop":
			if a.Crop == nil {
				c.Segments[c.Active].Crop = nil
			} else {
				crop := *a.Crop
				crop.Left = max(0, min(719, crop.Left))
				crop.Top = max(0, min(1279, crop.Top))
				crop.Right = max(crop.Left+1, min(720, crop.Right))
				crop.Bottom = max(crop.Top+1, min(1280, crop.Bottom))
				c.Segments[c.Active].Crop = &crop
			}
		case "stickers":
			c.Segments[c.Active].Stickers = slices.Clone(a.Stickers)
		case "reset":
			part := interval(0, c.Duration)
			part.Stickers = c.Segments[c.Active].Stickers
			part.Crop = c.Segments[c.Active].Crop
			c.Segments[c.Active] = part
		case "batch":
			s.applyBatch(*c)
		}
	}
	s.recalculate()
}
func (s *Timeline) recalculate() {
	s.Duration, s.Invalid, s.Count = 0, 0, 0
	for i := range s.Clips {
		c := &s.Clips[i]
		c.Length, c.Invalid = 0, 0
		for j := range c.Segments {
			p := &c.Segments[j]
			p.validate(c.Duration)
			p.Offset = s.Duration
			s.Count++
			if p.Error != "" {
				c.Invalid++
				s.Invalid++
				continue
			}
			s.Duration += p.Length
			c.Length += p.Length
		}
		c.gaps()
	}
	s.configureExport()
}

// Reserve space for packet tables, encoder rate fluctuations and AAC.
func (s *Timeline) configureExport() {
	s.Width, s.Height, s.FPS = 720, 1280, 30
	s.MaxBytes, s.AudioRate = 100_000_000, 128_000
	s.VideoRate = 0
	s.ExportError = ""
	s.Duration = math.Round(s.Duration*1e9) / 1e9
	switch {
	case len(s.Clips) == 0:
		s.ExportError = "请添加视频"
	case s.Invalid > 0:
		s.ExportError = "请检查标红的片段"
	case s.Duration < 5:
		s.ExportError = "成片至少 5 秒，还差 " + display(math.Ceil((5-s.Duration)*1000)/1000) + " 秒"
	case s.Duration > 600:
		s.ExportError = "成片最多 600 秒，请缩短 " + display(math.Ceil((s.Duration-600)*1000)/1000) + " 秒"
	default:
		for _, c := range s.Clips {
			for j, p := range c.Segments {
				if math.Round((p.Offset+p.Length)*30) <= math.Round(p.Offset*30) {
					s.ExportError = "「" + c.Name + "」第 " + strconv.Itoa(j+1) + " 段短于一帧，请延长"
					return
				}
			}
		}
		duration := math.Round(s.Duration*float64(s.FPS)) / float64(s.FPS)
		s.VideoRate = min(6_000_000, int(float64(s.MaxBytes)*8*0.91/duration)-s.AudioRate)
	}
}
