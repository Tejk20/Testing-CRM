from django.urls import include, path

urlpatterns = [
    path("analytics/", include("apps.integrations.analytics.urls")),
    path("automation/", include("apps.integrations.automation.urls")),
    path("webhooks/", include("apps.integrations.webhooks.urls")),
    path("api-keys/", include("apps.integrations.api_keys.urls")),
]
