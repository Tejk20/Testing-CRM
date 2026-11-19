from django.db import models

from apps.core.models import TenantModel

from .normalize import normalize_phone


class Customer(TenantModel):
    name = models.CharField(max_length=200)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=30, blank=True)
    company_name = models.CharField(max_length=200, blank=True)
    gst_number = models.CharField(max_length=20, blank=True)
    address = models.TextField(blank=True)
    notes = models.TextField(blank=True)
    # Derived from `phone` on every save; used only to find duplicates.
    phone_normalized = models.CharField(max_length=15, blank=True, editable=False)

    class Meta:
        indexes = [
            models.Index(fields=["organization", "name"]),
            models.Index(fields=["organization", "phone_normalized"]),
        ]

    def save(self, *args, **kwargs):
        self.phone_normalized = normalize_phone(self.phone)
        update_fields = kwargs.get("update_fields")
        if update_fields is not None and "phone_normalized" not in update_fields:
            kwargs["update_fields"] = [*update_fields, "phone_normalized"]
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name
