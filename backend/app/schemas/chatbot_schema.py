from typing import Literal, Optional
from uuid import UUID
from pydantic import BaseModel, Field, model_validator


class ChatbotRequest(BaseModel):
    message: str
    career_id: Optional[str] = None
    mode: Literal["guidance", "pilot"] = "guidance"
    context_after_id: UUID | None = None
    include_prior_context: bool = True
    learning_course_id: str | None = Field(default=None, pattern=r"^[a-zA-Z0-9_-]{1,100}$")
    learning_lesson_id: str | None = Field(default=None, pattern=r"^[a-zA-Z0-9_-]{1,120}$")
    education_opportunity_id: UUID | None = None

    @model_validator(mode="after")
    def validate_scoped_context(self):
        if self.learning_lesson_id and not self.learning_course_id:
            raise ValueError("A course is required for lesson context.")
        if self.education_opportunity_id and self.learning_course_id:
            raise ValueError("Choose one learning or education context.")
        return self


class ChatbotResponse(BaseModel):
    message_id: str
    question: str
    response: str
