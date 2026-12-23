from pydantic import BaseModel, Field


class PostingLookup(BaseModel):
    url: str = Field(min_length=1, max_length=1000)


class PostingRead(BaseModel):
    """What a posting link says, ready to fill in the New application form."""

    site: str
    company: str
    # Set when the user already has this company.
    company_id: int | None
    position: str
    location: str | None
    remote: bool
    posting_text: str | None
