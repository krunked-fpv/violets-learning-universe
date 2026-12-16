#!/usr/bin/env python3
"""
Bake warm neural voice clips for a week cartridge.

ONE-COMMAND RE-BAKE (from the repo root):

    python scripts/bake-voice.py 2026-12-14

Requires the `edge-tts` package (Microsoft Edge neural voices; network is needed only at
bake time, the resulting MP3s play fully offline). Install it into an isolated venv, never
globally and never inside the repo, e.g. on Windows PowerShell:

    python -m venv "$env:TEMP\\edge-tts-venv"
    & "$env:TEMP\\edge-tts-venv\\Scripts\\python.exe" -m pip install edge-tts
    & "$env:TEMP\\edge-tts-venv\\Scripts\\python.exe" scripts/bake-voice.py 2026-12-14

What it does:
  * Parses `src/weeks/<weekId>.ts` for the `affirmation` text and every spelling word's
    `word` + `sentenceClue` (no duplicated data list to drift out of sync).
  * Writes, ONLY into `public/audio/<weekId>/`:
        affirmation.mp3          the cartridge affirmation
        <word>.mp3               the single spelling word, spoken clearly
        <word>-sentence.mp3      the sentence clue with the `_____` blank filled by the word
                                 (audio-only, so it is not a spelling spoiler on screen)
  * Output is edge-tts native mono 24 kHz 48 kbps MP3.
  * Prints the slug list to paste into the cartridge `voiceManifest` array.

Options:
  --voice en-US-AvaNeural   neural voice name (default: warm, caring US voice)
  --dry-run                 print what would be spoken without calling the TTS service
"""

from __future__ import annotations

import argparse
import asyncio
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_VOICE = "en-US-AvaNeural"
WORD_RATE = "-15%"  # single words: a touch slower for crisp phonics
SPEECH_RATE = "-10%"  # sentences + affirmation: slightly slowed, still natural
SLUG_RE = re.compile(r"^[a-z0-9-]+$")
WEEK_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _ts_string(raw: str) -> str:
    """Decode a single-quoted TypeScript string literal body."""
    return raw.replace("\\'", "'").replace('\\"', '"').replace("\\\\", "\\")


def parse_cartridge(week_id: str) -> list[tuple[str, str, str]]:
    """Return [(slug, text, rate)] for every clip the cartridge needs."""
    src_path = REPO_ROOT / "src" / "weeks" / f"{week_id}.ts"
    src = src_path.read_text(encoding="utf-8")
    lit = r"'((?:[^'\\]|\\.)*)'"

    m = re.search(r"\baffirmation:\s*" + lit, src)
    if not m:
        raise SystemExit(f"No affirmation found in {src_path}")
    clips: list[tuple[str, str, str]] = [("affirmation", _ts_string(m.group(1)), SPEECH_RATE)]

    block = re.search(r"\bspellingWords:\s*\[(.*?)\n\s*\],", src, re.S)
    if not block:
        raise SystemExit(f"No spellingWords array found in {src_path}")
    entries = re.findall(
        r"\bword:\s*" + lit + r".*?\bsentenceClue:\s*" + lit, block.group(1), re.S
    )
    if not entries:
        raise SystemExit(f"No spelling words with sentenceClue found in {src_path}")

    seen = {"affirmation"}
    for raw_word, raw_clue in entries:
        word = _ts_string(raw_word).strip().lower()
        clue = _ts_string(raw_clue)
        if "_____" not in clue:
            raise SystemExit(f"sentenceClue for '{word}' has no _____ blank")
        if word not in seen:
            clips.append((word, f"{word.capitalize()}.", WORD_RATE))
            seen.add(word)
        sent_slug = f"{word}-sentence"
        if sent_slug not in seen:
            clips.append((sent_slug, clue.replace("_____", word), SPEECH_RATE))
            seen.add(sent_slug)

    # Arena 4 Grammar words + Synonym/Antonym word pairs (all "Tap to Hear" pills)
    a4_grammar = re.search(r"\bgrammarWords:\s*\[(.*?)\n\s*\],", src, re.S)
    if a4_grammar:
        for raw_word in re.findall(r"\bword:\s*" + lit, a4_grammar.group(1)):
            word = _ts_string(raw_word).strip().lower()
            if word and word not in seen:
                clips.append((word, f"{word.capitalize()}.", WORD_RATE))
                seen.add(word)

    a4_pairs = re.search(r"\bwordPairs:\s*\[(.*?)\n\s*\],", src, re.S)
    if a4_pairs:
        for raw_left, raw_right in re.findall(
            r"\bleft:\s*" + lit + r".*?\bright:\s*" + lit, a4_pairs.group(1), re.S
        ):
            for raw_word in (raw_left, raw_right):
                word = _ts_string(raw_word).strip().lower()
                if word and word not in seen:
                    clips.append((word, f"{word.capitalize()}.", WORD_RATE))
                    seen.add(word)

    return clips


async def bake(week_id: str, voice: str, dry_run: bool, missing_only: bool = False) -> None:
    out_dir = (REPO_ROOT / "public" / "audio" / week_id).resolve()
    allowed_root = (REPO_ROOT / "public" / "audio").resolve()
    if out_dir.parent != allowed_root:
        raise SystemExit(f"Refusing to write outside public/audio/<weekId>/: {out_dir}")

    clips = parse_cartridge(week_id)
    if not dry_run:
        try:
            import edge_tts  # type: ignore
        except ImportError:
            raise SystemExit("edge-tts is not installed (see the header of this script).")
        out_dir.mkdir(parents=True, exist_ok=True)

    total = 0
    for slug, text, rate in clips:
        if not SLUG_RE.match(slug):
            raise SystemExit(f"Unsafe slug: {slug!r}")
        target = (out_dir / f"{slug}.mp3").resolve()
        if target.parent != out_dir:
            raise SystemExit(f"Refusing to write outside {out_dir}: {target}")
        if dry_run:
            status = "skip" if (missing_only and target.exists()) else "dry-run"
            print(f"[{status}] {slug:<18} {rate:>5}  {text}")
            continue
        if missing_only and target.exists() and target.stat().st_size > 2000:
            size = target.stat().st_size
            total += size
            print(f"kept  {slug:<18} {size / 1024:6.1f} KB")
            continue
        communicate = edge_tts.Communicate(text, voice, rate=rate)
        await communicate.save(str(target))
        size = target.stat().st_size
        total += size
        print(f"baked {slug:<18} {size / 1024:6.1f} KB  {text}")

    slugs = [slug for slug, _, _ in clips]
    if not dry_run:
        print(f"\n{len(slugs)} clips, {total / 1024:.1f} KB total in {out_dir}")
    print("\nvoiceManifest: [")
    for slug in slugs:
        print(f"    '{slug}',")
    print("],")


def main() -> None:
    parser = argparse.ArgumentParser(description="Bake neural voice clips for a week cartridge.")
    parser.add_argument("week_id", nargs="?", default="2026-12-14")
    parser.add_argument("--voice", default=DEFAULT_VOICE)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--missing-only", action="store_true")
    args = parser.parse_args()
    if not WEEK_RE.match(args.week_id):
        raise SystemExit(f"weekId must look like YYYY-MM-DD, got {args.week_id!r}")
    asyncio.run(bake(args.week_id, args.voice, args.dry_run, args.missing_only))


if __name__ == "__main__":
    sys.exit(main())
