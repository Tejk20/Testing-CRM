from rest_framework.routers import SimpleRouter

from .views import LeadViewSet

router = SimpleRouter()
router.register("leads", LeadViewSet, basename="lead")
# next: router.register("pipelines", ...), router.register("deals", ...)

urlpatterns = router.urls
