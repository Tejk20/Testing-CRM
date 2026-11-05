from django.contrib import admin

from .models import License, Plan


@admin.register(Plan)
class PlanAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "price_monthly", "price_yearly", "max_seats", "is_active")


@admin.register(License)
class LicenseAdmin(admin.ModelAdmin):
    list_display = ("organization", "plan", "status", "seats", "valid_until", "updates_until")
    list_filter = ("status", "plan")
    search_fields = ("organization__name", "license_key")
