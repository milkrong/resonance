"""Voice lookup, model selection and WAV encoding for Chatterbox 0.1.6."""

import io
import re
import wave
from collections.abc import Callable
from contextlib import contextmanager, nullcontext
from pathlib import Path
from threading import Lock
from typing import TYPE_CHECKING, Literal
from unicodedata import category

if TYPE_CHECKING:
    from chatterbox_api import TTSRequest

Language = Literal["zh", "en"]
# Mirror the client-side Unicode Script=Han check without additional dependencies.
_HAN = re.compile(
    r"[\u2e80-\u2e99\u2e9b-\u2ef3\u2f00-\u2fd5\u3005\u3007\u3021-\u3029\u3038-\u303b"
    r"\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufa6d\ufa70-\ufad9"
    r"\U00016fe2-\U00016fe3\U00016ff0-\U00016ff6\U00020000-\U0002a6df"
    r"\U0002a700-\U0002b81d\U0002b820-\U0002cead\U0002ceb0-\U0002ebe0"
    r"\U0002ebf0-\U0002ee5d\U0002f800-\U0002fa1d\U00030000-\U0003134a\U00031350-\U00033479]"
)
_VOICE_KEY = re.compile(
    r"voices/(?:system|orgs/[\w-]+)/[\w-]+(?:\.[a-zA-Z0-9]+)?", re.ASCII
)

# Both decoders stop at 1,000 speech tokens (about 40 seconds). Leave room
# for slow speech and for Chinese characters expanding into Cangjie tokens.
_CHUNK_LIMIT = {"zh": 80, "en": 240}
_BREAKS = (
    re.compile(r"""(?:[。！？!?…]+|(?<!\d)\.+|\.(?!\d)|\n+)["'”’」』）)]*"""),
    re.compile(r"[，、；：,;:]"),
    re.compile(r"\s+"),
)


def detect_language(prompt: str) -> Language:
    return "zh" if _HAN.search(prompt) else "en"


def split_prompt(prompt: str, language: Language) -> list[str]:
    """Prefer complete sentences, then clauses and words, then a hard cut."""
    limit = _CHUNK_LIMIT[language]
    remaining = prompt.strip()
    chunks = []
    while len(remaining) > limit:
        for boundary in _BREAKS:
            end = max(
                (m.end() for m in boundary.finditer(remaining, 0, limit)), default=0
            )
            if end:
                break
        end = end or limit
        # Keep a trailing full stop or closing quote with some spoken text.
        if (end == limit and category(remaining[end]) in {"Po", "Pe", "Pf"}) or (
            language == "zh" and len(remaining[end:].strip()) <= 3 and end > limit // 2
        ):
            end = limit // 2
        chunks.append(remaining[:end].rstrip())
        remaining = remaining[end:].lstrip()
    if remaining:
        chunks.append(remaining)
    return chunks


class VoiceUnavailable(ValueError):
    pass


def voice_path(root: Path, key: str) -> Path:
    if not _VOICE_KEY.fullmatch(key):
        raise VoiceUnavailable
    try:
        path = (root / key).resolve(strict=True)
        if not path.is_relative_to(root.resolve() / "voices") or not path.is_file():
            raise VoiceUnavailable
    except (FileNotFoundError, NotADirectoryError, RuntimeError):
        raise VoiceUnavailable from None
    return path


def load_model(language: Language):
    if language == "zh":
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS

        model = ChatterboxMultilingualTTS.from_pretrained(device="cuda")
        # 0.1.6 otherwise silently falls back to unencoded glyphs on download errors.
        if not model.tokenizer.cangjie_converter.word2cj:
            raise RuntimeError("Chinese tokenizer unavailable")
        return model

    from chatterbox.tts_turbo import ChatterboxTurboTTS

    return ChatterboxTurboTTS.from_pretrained(device="cuda")


def _pcm16(wav) -> bytes:
    """Downmix Chatterbox's CPU tensor and limit peaks before quantization."""
    import numpy as np

    samples = np.asarray(wav, dtype=np.float32)
    if samples.ndim == 2:
        samples = samples.mean(axis=0)
    if samples.ndim != 1 or not samples.size or not np.isfinite(samples).all():
        raise ValueError("Invalid model audio")
    peak = max(1.0, float(np.abs(samples).max()))
    return np.rint(samples * (32767 / peak)).astype("<i2").tobytes()


@contextmanager
def _segment_hooks(model):
    # Chatterbox 0.1.6 registers alignment spies for each multilingual
    # inference and discards their handles. They otherwise live as long as the
    # cached model. Only one request holds the model lock here.
    hooks = [layer.self_attn._forward_hooks for layer in model.t3.tfmr.layers]
    previous = [set(mapping) for mapping in hooks]
    try:
        yield
    finally:
        for mapping, keep in zip(hooks, previous):
            for key in mapping.keys() - keep:
                del mapping[key]


class Inference:
    """Load each model on first use and keep its voice state request-local."""

    def __init__(self, root: Path, loader: Callable = load_model):
        self.root = root
        self.load_model = loader
        self.models = {}
        self.lock = Lock()

    def __call__(self, request: "TTSRequest") -> bytes:
        path = voice_path(self.root, request.voice_key)
        language = request.language
        options = {
            "temperature": request.temperature,
            "top_p": request.top_p,
            "repetition_penalty": request.repetition_penalty,
        }
        if language == "zh":
            # Multilingual divides logits by temperature, including at zero.
            options.update(
                language_id="zh", temperature=max(request.temperature, 0.001)
            )
        else:
            options.update(top_k=request.top_k, norm_loudness=request.norm_loudness)

        buffer = io.BytesIO()
        with self.lock:
            if language not in self.models:
                self.models[language] = self.load_model(language)
            model = self.models[language]
            try:
                with wave.open(buffer, "wb") as output:
                    output.setnchannels(1)
                    output.setsampwidth(2)
                    output.setframerate(model.sr)
                    # The first reference prepares model.conds for all chunks.
                    chunks = split_prompt(request.prompt, language)
                    for index, chunk in enumerate(chunks):
                        # The multilingual alignment analyzer needs >5 tokens
                        # including the language and the two boundary tokens.
                        if language == "zh" and len(chunk) < 4:
                            chunk += "，。"
                        with (
                            _segment_hooks(model) if language == "zh" else nullcontext()
                        ):
                            wav = model.generate(
                                chunk,
                                audio_prompt_path=str(path) if index == 0 else None,
                                **options,
                            )
                        output.writeframesraw(_pcm16(wav))
            finally:
                model.conds = None
        return buffer.getvalue()
