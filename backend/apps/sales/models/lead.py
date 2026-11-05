from django.conf import settings
from django.db import models

from apps.core.models import TenantModel
from apps.customers.models import Customer


class Lead(TenantModel):
    class Status(models.TextChoices):
        NEW = "new", "New"
        CONTACTED = "contacted", "Contacted"
        QUALIFIED = "qualified", "Qualified"
        WON = "won", "Won"
        LOST = "lost", "Lost"

    name = models.CharField(max_length=200)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=30, blank=True)
    source = models.CharField(max_length=60, blank=True)  # website, referral, walk-in ...
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.NEW)
    estimated_value = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.SET_NULL, related_name="leads")

    class Meta:
        app_label = "sales"
        indexes = [models.Index(fields=["organization", "status"])]

    def __str__(self):
        return self.name
