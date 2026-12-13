"""Accessible player labels include their changing, visible values."""

import re

REWIND = re.compile(r"^\d{2,} \x2f \d{2,} · 回到起步$")
SPEED = re.compile(r"^\d+(?:\.\d+)?× · 播放速度$")
