"""Deploy with R2_ACCOUNT_ID and R2_BUCKET_NAME exported in the shell.

Modal secrets: cloudflare-r2 (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY),
hf-token (HF_TOKEN) and chatterbox-api-key (CHATTERBOX_API_KEY).
"""

import os
from pathlib import Path

import modal

R2_MOUNT_PATH = "/r2"
r2_config = {key: os.environ[key] for key in ("R2_BUCKET_NAME", "R2_ACCOUNT_ID")}
r2_bucket = modal.CloudBucketMount(
    r2_config["R2_BUCKET_NAME"],
    bucket_endpoint_url=f"https://{r2_config['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com",
    secret=modal.Secret.from_name("cloudflare-r2"),
    read_only=True,
)

image = (
    modal.Image.debian_slim(python_version="3.10")
    .uv_pip_install(
        "chatterbox-tts==0.1.6",
        "fastapi[standard]==0.124.4",
        "pydantic==2.11.10",
    )
    .env(r2_config)
    .add_local_python_source("chatterbox_api", "chatterbox_inference")
)
app = modal.App("chatterbox-tts", image=image)


# Use Modal's default of one input per container. Chatterbox stores mutable
# voice conditionals on the model while processing a multi-segment request.
@app.cls(
    gpu="a10g",
    timeout=1800,
    scaledown_window=60 * 5,
    secrets=[
        modal.Secret.from_name("hf-token"),
        modal.Secret.from_name("chatterbox-api-key"),
    ],
    volumes={R2_MOUNT_PATH: r2_bucket},
)
class Chatterbox:
    @modal.enter()
    def setup(self):
        from chatterbox_inference import Inference

        self.inference = Inference(Path(R2_MOUNT_PATH))

    @modal.asgi_app()
    def serve(self):
        from chatterbox_api import create_app

        return create_app(self.inference)

    @modal.method()
    def generate(self, payload: dict) -> bytes:
        from chatterbox_api import TTSRequest

        return self.inference(TTSRequest.model_validate(payload))


@app.local_entrypoint()
def test(
    prompt: str = "Chatterbox running on Modal [chuckle].",
    voice_key: str = "voices/system/default.wav",
    output_path: str = "/tmp/chatterbox-tts/output.wav",
    temperature: float = 0.8,
    top_p: float = 0.95,
    top_k: int = 1000,
    repetition_penalty: float = 1.2,
    norm_loudness: bool = True,
    language: str = "",
):
    payload = {
        "prompt": prompt,
        "voice_key": voice_key,
        "temperature": temperature,
        "top_p": top_p,
        "top_k": top_k,
        "repetition_penalty": repetition_penalty,
        "norm_loudness": norm_loudness,
    }
    if language:
        payload["language"] = language
    audio_bytes = Chatterbox().generate.remote(payload)
    output_file = Path(output_path)
    output_file.parent.mkdir(parents=True, exist_ok=True)
    output_file.write_bytes(audio_bytes)
    print(f"Audio saved to {output_file}")
