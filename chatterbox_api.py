"""FastAPI contract shared by the Modal service and offline type generation."""

import hmac
import logging
import os
from collections.abc import Callable

from fastapi import Depends, FastAPI, HTTPException, Response, Security
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.security import APIKeyHeader
from pydantic import BaseModel, Field

from chatterbox_inference import Language, VoiceUnavailable, detect_language


class TTSRequest(BaseModel):
    """Request model for text-to-speech generation."""

    prompt: str = Field(min_length=1, max_length=5000, pattern=r"\S")
    voice_key: str = Field(min_length=1, max_length=300)
    language: Language = Field(
        default_factory=lambda data: detect_language(data.get("prompt", "")),
        description="Defaults to zh when the prompt contains Han characters, otherwise en.",
    )
    temperature: float = Field(default=0.8, ge=0.0, le=2.0)
    top_p: float = Field(default=0.95, ge=0.0, le=1.0)
    top_k: int = Field(default=1000, ge=1, le=10000, description="English Turbo only.")
    repetition_penalty: float = Field(default=1.2, ge=1.0, le=2.0)
    norm_loudness: bool = Field(default=True, description="English Turbo only.")


class ErrorResponse(BaseModel):
    detail: str


api_key = APIKeyHeader(name="x-api-key", scheme_name="ApiKeyAuth", auto_error=False)


def verify_api_key(value: str | None = Security(api_key)):
    expected = os.environ.get("CHATTERBOX_API_KEY")
    if (
        not expected
        or not value
        or not hmac.compare_digest(expected.encode(), value.encode())
    ):
        raise HTTPException(status_code=403, detail="Invalid API key")


def create_app(generate: Callable[[TTSRequest], bytes]) -> FastAPI:
    app = FastAPI(
        title="Chatterbox TTS API",
        description="Chinese and English text-to-speech with voice cloning",
        dependencies=[Depends(verify_api_key)],
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request, error):
        # FastAPI's default response echoes invalid inputs, including prompts.
        return JSONResponse(
            status_code=422, content={"detail": "Invalid speech request"}
        )

    @app.post(
        "/generate",
        response_class=Response,
        responses={
            200: {
                "content": {
                    "audio/wav": {"schema": {"type": "string", "format": "binary"}}
                }
            },
            400: {"model": ErrorResponse},
            403: {"model": ErrorResponse},
            422: {"model": ErrorResponse},
            500: {"model": ErrorResponse},
        },
    )
    def generate_speech(request: TTSRequest):
        try:
            return Response(content=generate(request), media_type="audio/wav")
        except VoiceUnavailable:
            raise HTTPException(status_code=400, detail="Voice unavailable") from None
        except Exception as error:  # noqa: BLE001 - avoid leaking third-party errors
            logging.getLogger(__name__).error(
                "Speech generation failed (%s)", type(error).__name__
            )
            raise HTTPException(
                status_code=500, detail="Failed to generate audio"
            ) from None

    return app


if __name__ == "__main__":
    import json

    print(json.dumps(create_app(lambda request: b"").openapi()))
