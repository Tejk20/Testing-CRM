from rest_framework.routers import SimpleRouter

from .deal_views import DealViewSet
from .followup_views import FollowUpViewSet
from .views import LeadViewSet

router = SimpleRouter()
router.register("leads", LeadViewSet, basename="lead")
router.register("deals", DealViewSet, basename="deal")
router.register("followups", FollowUpViewSet, basename="followup")

urlpatterns = router.urls
