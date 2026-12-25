from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class ConsoleRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_max_length=512)
    action: Literal["index", "weekly", "login", "logout", "comparison", "submit", "task"]
    session: str = Field("", pattern=r"^([a-zA-Z0-9_-]{43})?$")
    destination: str = Field("", max_length=2048)
    start: str = ""
    end: str = ""
    week: str = ""
    revision: str = ""
    mode: str = ""
    token: str = ""
    task_id: str = Field("", pattern=r"^[0-9]{0,16}$")
    expired: bool = False
    login: bool = False
    client: str = Field("", pattern=r"^([a-f0-9]{64})?$")
