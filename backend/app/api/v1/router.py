from fastapi import APIRouter
from app.api.v1 import enterprise, evaluator, voice, workspace

api_router = APIRouter()
api_router.include_router(workspace.router)
api_router.include_router(voice.router)
api_router.include_router(evaluator.router)
api_router.include_router(enterprise.router)
