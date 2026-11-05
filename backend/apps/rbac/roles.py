from django.db import models


class Role(models.TextChoices):
    CEO = "ceo", "CEO"
    ADMIN = "admin", "Admin"
    SALES = "sales", "Sales"
    ACCOUNTS = "accounts", "Accounts"
    OPERATIONS = "operations", "Operations"
