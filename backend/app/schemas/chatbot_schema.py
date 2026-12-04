from typing import Literal, Optional
from uuid import UUID
from pydantic import BaseModel, Field


class ChatbotRequest(BaseModel):
    message: str
    career_id: Optional[str] = None
    mode: Literal["guidance", "pilot"] = "guidance"
    context_after_id: UUID | None = None
    include_prior_context: bool = True
    learning_course_id: str | None = Field(default=None, pattern=r"^[a-zA-Z0-9_-]{1,100}$")


class ChatbotResponse(BaseModel):
    message_id: str
    question: str
    response: str
