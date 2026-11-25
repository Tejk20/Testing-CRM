"""Single place that lists every module's URLs under /api/v1/.

To add a module: create apps/<module>/urls.py with a router, add the app to INSTALLED_APPS
(config/settings/base.py), then make sure it is listed here.
"""

from django.urls import include, path

from apps.integrations.automation.public_enquiry import PublicEnquiryView

urlpatterns = [
    path("public/enquiries/", PublicEnquiryView.as_view()),
    # platform layer
    path("auth/", include("apps.accounts.urls")),
    path("", include("apps.organizations.urls")),
    path("", include("apps.licensing.urls")),
    path("", include("apps.billing.urls")),
    path("", include("apps.audit.urls")),
    # business layer
    path("", include("apps.customers.urls")),
    path("", include("apps.sales.urls")),
    path("", include("apps.orders.urls")),
    path("", include("apps.employees.urls")),
    path("", include("apps.tasks.urls")),
    path("", include("apps.vendors.urls")),
    path("", include("apps.finance.urls")),
    path("", include("apps.approvals.urls")),
    path("", include("apps.notifications.urls")),
    # integration layer
    path("integrations/", include("apps.integrations.urls")),
]
