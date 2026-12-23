"""Where backups are kept: a bucket that speaks the S3 API (Cloudflare R2 for JobBear).

It has to be somewhere other than the database's own host, or one lost account would take
the database and its backups together. Nothing here deletes: old backups expire through the
bucket's own lifecycle rule, so a bug in JobBear can't wipe them.
"""

from pathlib import Path
from typing import Any

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from app.config import Settings


class S3BackupStore:
    def __init__(self, settings: Settings) -> None:
        self._bucket = settings.backup_s3_bucket
        self._client: Any = boto3.client(
            "s3",
            endpoint_url=settings.backup_s3_endpoint,
            aws_access_key_id=settings.backup_s3_access_key_id,
            aws_secret_access_key=settings.backup_s3_secret_access_key,
            region_name="auto",  # R2 has no regions; S3's API insists on one
            config=Config(
                connect_timeout=10,
                read_timeout=60,
                retries={"max_attempts": 3},
                # boto3 adds newer AWS checksums by default; other S3 services may refuse them.
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
            ),
        )

    def exists(self, key: str) -> bool:
        try:
            self._client.head_object(Bucket=self._bucket, Key=key)
        except ClientError as e:
            # Only "not there" is False. A bad key or a missing bucket must fail loudly.
            if e.response.get("Error", {}).get("Code") in {"404", "NoSuchKey", "NotFound"}:
                return False
            raise
        return True

    def upload(self, path: Path, key: str) -> None:
        self._client.upload_file(str(path), self._bucket, key)

    def download(self, key: str, path: Path) -> None:
        self._client.download_file(self._bucket, key, str(path))

    def latest(self, prefix: str) -> str | None:
        """The newest backup's key. Keys end in the date, so the last by name is the newest."""
        pages = self._client.get_paginator("list_objects_v2").paginate(
            Bucket=self._bucket, Prefix=prefix
        )
        keys = [item["Key"] for page in pages for item in page.get("Contents", [])]
        return max(keys, default=None)
