"""Celery app for background jobs (invoice PDFs, reminders, license expiry checks, event delivery).

DJANGO_SETTINGS_MODULE must be set by the caller (manage.py, wsgi, docker-compose, CI).
Run a worker with:  celery -A config worker -l info
"""

from celery import Celery

app = Celery("snatcho")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()
