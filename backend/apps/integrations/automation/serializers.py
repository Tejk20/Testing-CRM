"""Reject browser-supplied identity, addresses and provider configuration."""
from rest_framework import serializers

from .templates import TEMPLATES


class StrictSerializer(serializers.Serializer):
    def to_internal_value(self, data):
        if hasattr(data, "keys"):
            unknown = set(data.keys()) - set(self.fields)
            if unknown:
                raise serializers.ValidationError({key: "This field is not accepted." for key in sorted(unknown)})
        return super().to_internal_value(data)


class WorkspaceQuerySerializer(StrictSerializer):
    limit = serializers.IntegerField(default=20, min_value=1, max_value=100)


class EmptyQuerySerializer(StrictSerializer):
    pass


class EmailDraftSerializer(StrictSerializer):
    template_key = serializers.ChoiceField(choices=list(TEMPLATES))
    record_id = serializers.UUIDField()


class OAuthCompleteSerializer(StrictSerializer):
    state = serializers.CharField(max_length=256)
    code = serializers.CharField(max_length=4096)


class MailSyncSerializer(StrictSerializer):
    full = serializers.BooleanField(default=False)


class MailListSerializer(StrictSerializer):
    offset = serializers.IntegerField(default=0, min_value=0, max_value=100000)
    limit = serializers.IntegerField(default=50, min_value=1, max_value=100)


class MailComposeSerializer(StrictSerializer):
    to = serializers.EmailField(required=False, default="", allow_blank=True)
    subject = serializers.CharField(required=False, default="", allow_blank=True, max_length=998)
    body = serializers.CharField(max_length=100000, trim_whitespace=False)
    reply_to_id = serializers.UUIDField(required=False)


class MailSendSerializer(StrictSerializer):
    idempotency_key = serializers.UUIDField()
    dry_run = serializers.BooleanField(default=True)
    confirm_send = serializers.BooleanField(default=False)
