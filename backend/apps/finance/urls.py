from rest_framework.routers import SimpleRouter

from .views import DealPaymentViewSet

router = SimpleRouter()
router.register("deal-payments", DealPaymentViewSet, basename="deal-payment")

urlpatterns = router.urls
