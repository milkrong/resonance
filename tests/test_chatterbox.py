"""Run with python3 -m unittest discover -s tests. No GPU or cloud access."""

import io
import os
import sys
import tempfile
import unittest
import wave
from importlib.util import find_spec
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from chatterbox_inference import (
    Inference,
    VoiceUnavailable,
    detect_language,
    split_prompt,
    voice_path,
)


class TextTests(unittest.TestCase):
    def test_han_detection_includes_mixed_and_supplementary_text(self):
        for text in ["Hello 世界!", "漢語", "𠀀", "㐀", "〇"]:
            self.assertEqual(detect_language(text), "zh")
        self.assertEqual(detect_language("Hello, 123! [laugh]"), "en")

    def test_sentence_boundaries_keep_closing_quotes_and_decimals(self):
        for sentence, rest, language in [
            ("他说：“你好！”", "我" * 78, "zh"),
            ("Hello.", "It costs 1.23 " + "z" * 222, "en"),
        ]:
            self.assertEqual(split_prompt(sentence + rest, language), [sentence, rest])

    def test_long_prompts_lose_no_content_even_without_punctuation(self):
        for char, language, limit in [("音", "zh", 80), ("x", "en", 240)]:
            prompt = char * 5000
            parts = split_prompt(prompt, language)
            self.assertEqual("".join(parts), prompt)
            self.assertTrue(all(0 < len(part) <= limit for part in parts))

    def test_final_punctuation_and_quotes_never_become_a_separate_request(self):
        for text in ["好" * 80 + "。", "好" * 79 + "！”"]:
            parts = split_prompt(text, "zh")
            self.assertEqual("".join(parts), text)
            self.assertTrue(all("好" in part and len(part) <= 80 for part in parts))

    def test_tiny_trailing_phrases_are_rebalanced(self):
        for text in ["好" * 80 + "A", "好" * 80 + " ！"]:
            parts = split_prompt(text, "zh")
            self.assertEqual("".join(parts), text)
            self.assertTrue(all(len(part) > 3 for part in parts))

    def test_falls_back_to_clauses_then_word_breaks(self):
        self.assertEqual(
            split_prompt("开头，" + "好" * 80, "zh"), ["开头，", "好" * 80]
        )
        self.assertEqual(split_prompt("two " + "x" * 239, "en"), ["two", "x" * 239])


class InferenceTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.voice = self.root / "voices/system/speaker.wav"
        self.voice.parent.mkdir(parents=True)
        self.voice.touch()
        self.request = SimpleNamespace(
            prompt="Hello",
            voice_key="voices/system/speaker.wav",
            language="en",
            temperature=0.9,
            top_p=0.8,
            top_k=200,
            repetition_penalty=1.3,
            norm_loudness=False,
        )
        self.model = Mock(sr=24000)
        self.model.t3.tfmr.layers = []
        self.loader = Mock(return_value=self.model)
        self.generate = Inference(self.root, self.loader)

    def test_only_regular_files_under_voice_directories(self):
        key = "voices/orgs/org_test/5ec2d65d-6cfc-4644-b068-7b36ad0a46df"
        (self.root / key).parent.mkdir(parents=True)
        (self.root / key).touch()
        self.assertEqual(voice_path(self.root, key), self.root / key)
        other = self.root / "generations/sample"
        other.parent.mkdir()
        other.touch()
        (self.voice.parent / "link").symlink_to(other)
        for key in [
            "voices/system",
            "voices/system/missing",
            "voices/system/link",
            "voices//system/speaker.wav",
            "voices/system/./speaker.wav",
            "voices/system/../../generations/sample",
            "voices/system/%2e%2e",
            "generations/sample",
            "/etc/passwd",
            str(self.voice),
            "voices\\system\\speaker.wav",
        ]:
            with self.subTest(key=key), self.assertRaises(VoiceUnavailable):
                voice_path(self.root, key)

    @patch("chatterbox_inference._pcm16", return_value=b"\x01\x00\x02\x00")
    def test_chinese_conditions_once_per_voice_and_returns_one_wav(self, _pcm):
        self.request.language = "zh"
        self.request.prompt = "语" * 81
        audio = self.generate(self.request)
        self.loader.assert_called_once_with("zh")
        first, second = self.model.generate.call_args_list
        self.assertEqual(first.args[0] + second.args[0], self.request.prompt)
        self.assertEqual(
            first.kwargs,
            {
                "language_id": "zh",
                "audio_prompt_path": str(self.voice),
                "temperature": 0.9,
                "top_p": 0.8,
                "repetition_penalty": 1.3,
            },
        )
        self.assertIsNone(second.kwargs.get("audio_prompt_path"))
        self.assertIsNone(self.model.conds)
        with wave.open(io.BytesIO(audio)) as result:
            self.assertEqual(result.getnchannels(), 1)
            self.assertEqual(result.getsampwidth(), 2)
            self.assertEqual(result.getframerate(), 24000)
            self.assertEqual(result.getnframes(), 4)

    @patch("chatterbox_inference._pcm16", return_value=b"\x00\x00")
    def test_english_keeps_turbo_options_and_reconditions_next_request(self, _pcm):
        self.generate(self.request)
        second = self.voice.parent / "other"
        second.touch()
        self.request.voice_key = "voices/system/other"
        self.generate(self.request)
        self.loader.assert_called_once_with("en")
        self.model.generate.assert_called_with(
            "Hello",
            audio_prompt_path=str(second),
            temperature=0.9,
            top_p=0.8,
            top_k=200,
            repetition_penalty=1.3,
            norm_loudness=False,
        )

    def test_multilingual_drops_only_new_attention_hooks_even_on_failure(self):
        hooks = {0: "existing"}
        self.model.t3.tfmr.layers = [
            SimpleNamespace(self_attn=SimpleNamespace(_forward_hooks=hooks))
        ]
        self.request.language = "zh"
        self.request.prompt = "A"

        def fail(chunk, **kwargs):
            hooks[1] = "current"
            self.assertGreater(len(chunk), 2)
            raise RuntimeError("failed")

        self.model.generate.side_effect = fail
        with self.assertRaises(RuntimeError):
            self.generate(self.request)
        self.assertEqual(hooks, {0: "existing"})

    def test_model_failure_clears_conditionals_and_avoids_zero_division(self):
        self.request.language = "zh"
        self.request.temperature = 0
        self.model.generate.side_effect = RuntimeError("GPU failed")
        with self.assertRaises(RuntimeError):
            self.generate(self.request)
        self.assertIsNone(self.model.conds)
        self.assertGreater(self.model.generate.call_args.kwargs["temperature"], 0)

    def test_missing_voice_does_not_load_weights_and_load_failures_propagate(self):
        self.request.voice_key = "voices/system/missing"
        with self.assertRaises(VoiceUnavailable):
            self.generate(self.request)
        self.loader.assert_not_called()
        self.request.voice_key = "voices/system/speaker.wav"
        self.loader.side_effect = RuntimeError("offline")
        with self.assertRaisesRegex(RuntimeError, "offline"):
            self.generate(self.request)

    def test_production_loader_selects_cuda_models_and_checks_chinese_dictionary(self):
        from chatterbox_inference import load_model

        multilingual, turbo = Mock(), Mock()
        with patch.dict(
            sys.modules,
            {
                "chatterbox.mtl_tts": multilingual,
                "chatterbox.tts_turbo": turbo,
            },
        ):
            zh = load_model("zh")
            multilingual.ChatterboxMultilingualTTS.from_pretrained.assert_called_once_with(
                device="cuda"
            )
            load_model("en")
            turbo.ChatterboxTurboTTS.from_pretrained.assert_called_once_with(
                device="cuda"
            )
            zh.tokenizer.cangjie_converter.word2cj = {}
            with self.assertRaises(RuntimeError):
                load_model("zh")


@unittest.skipUnless(find_spec("numpy"), "optional NumPy checks")
class AudioTests(unittest.TestCase):
    def test_pcm_shape_finite_values_and_peak_limiting(self):
        import numpy as np

        from chatterbox_inference import _pcm16

        audio = np.array([[2, -2, 1], [2, -2, -1]], dtype=np.float32)
        self.assertEqual(
            np.frombuffer(_pcm16(audio), dtype="<i2").tolist(), [32767, -32767, 0]
        )
        for bad in [[], [np.nan], [np.inf], [[[1.0]]]]:
            with self.assertRaises(ValueError):
                _pcm16(np.array(bad))


@unittest.skipUnless(
    find_spec("fastapi") and find_spec("httpx"), "optional FastAPI checks"
)
class EndpointTests(unittest.TestCase):
    def setUp(self):
        from fastapi.testclient import TestClient

        from chatterbox_api import create_app

        self.generate = Mock(return_value=b"wav")
        self.client = TestClient(create_app(self.generate))
        self.payload = {"prompt": "Hello 你好", "voice_key": "voices/system/user"}
        self.headers = {"X-Api-Key": "test-key"}
        env = patch.dict(os.environ, CHATTERBOX_API_KEY="test-key")
        env.start()
        self.addCleanup(env.stop)

    def test_old_requests_auto_detect_explicit_language_wins(self):
        for language, expected in [(None, "zh"), ("en", "en"), ("zh", "zh")]:
            if language:
                self.payload["language"] = language
            response = self.client.post(
                "/generate", json=self.payload, headers=self.headers
            )
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers["content-type"], "audio/wav")
            self.assertEqual(self.generate.call_args.args[0].language, expected)

    def test_validation_and_api_key_protect_generation(self):
        for headers in [{}, {"x-api-key": "wrong"}]:
            self.assertEqual(
                self.client.post(
                    "/generate", json=self.payload, headers=headers
                ).status_code,
                403,
            )
        for invalid in [{"prompt": "  "}, {"prompt": "秘" * 5001}, {"language": "fr"}]:
            response = self.client.post(
                "/generate", json=self.payload | invalid, headers=self.headers
            )
            self.assertEqual(response.status_code, 422)
            self.assertNotIn("秘", response.text)
            self.assertNotIn("voices/", response.text)
        self.generate.assert_not_called()

    def test_errors_never_echo_voice_paths_or_prompt(self):
        for error, status in [(VoiceUnavailable, 400), (RuntimeError, 500)]:
            self.generate.side_effect = error("private prompt /r2/voices/system/user")
            response = self.client.post(
                "/generate", json=self.payload, headers=self.headers
            )
            self.assertEqual(response.status_code, status)
            self.assertNotIn("private", response.text)
            self.assertNotIn("/r2", response.text)
