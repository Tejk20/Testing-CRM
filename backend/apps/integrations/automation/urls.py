from django.urls import path

from .views import EmailDraftView, EmailTemplateView, MailboxStatusView, WorkspaceView
from . import mail_views as mail
from . import action_views as actions
from .ceo_digest import CeoDigestView, ScheduledCeoDigestView
from . import marketing_views as marketing
from . import whatsapp_views as whatsapp

urlpatterns = [
    path("whatsapp/sender/", whatsapp.WhatsAppSenderView.as_view()),
    path("whatsapp/campaign/code/", whatsapp.WhatsAppCampaignCodeView.as_view()),
    path("whatsapp/campaign/send/", whatsapp.WhatsAppCampaignSendView.as_view()),
    path("ceo-digest/", CeoDigestView.as_view()),
    path("ceo-digest/scheduled/", ScheduledCeoDigestView.as_view()),
    path("marketing/", marketing.MarketingOverviewView.as_view()),
    path("marketing/configuration/", marketing.MarketingConfigurationView.as_view()),
    path("marketing/demo-report/", marketing.MarketingDemoView.as_view()),
    path("marketing/audits/", marketing.MarketingAuditView.as_view()),
    path("marketing/events/validate/", marketing.MarketingEventView.as_view()),
    path("marketing/rules/preview/", marketing.MarketingRulesView.as_view()),
    path("action-center/", actions.ActionCenterView.as_view()),
    path("action-center/mine/", actions.AssignedTasksView.as_view()),
    path("action-center/sections/<str:section>/", actions.SectionTasksView.as_view()),
    path("action-center/run/", actions.ActionRunView.as_view()),
    path("action-center/tasks/", actions.ActionCreateView.as_view()),
    path("action-center/tasks/<uuid:task_id>/", actions.ActionUpdateView.as_view()),
    path("action-center/tasks/<uuid:task_id>/history/", actions.ActionHistoryView.as_view()),
    path("action-center/notices/<uuid:notice_id>/read/", actions.NoticeReadView.as_view()),
    path("mail/oauth/start/", mail.OAuthStartView.as_view()),
    path("mail/oauth/complete/", mail.OAuthCompleteView.as_view()),
    path("mail/disconnect/", mail.MailDisconnectView.as_view()),
    path("mail/sync/", mail.MailSyncView.as_view()),
    path("mail/messages/", mail.MailListView.as_view()),
    path("mail/messages/<uuid:message_id>/", mail.MailDetailView.as_view()),
    path("mail/messages/<uuid:message_id>/read/", mail.MailReadView.as_view()),
    path("mail/drafts/", mail.MailComposeView.as_view()),
    path("mail/drafts/<uuid:draft_id>/", mail.MailDraftDetailView.as_view()),
    path("mail/drafts/<uuid:draft_id>/send/", mail.MailSendView.as_view()),
    path("mail/deliveries/", mail.MailDeliveriesView.as_view()),
    path("mail/deliveries/<uuid:delivery_id>/reconcile/", mail.MailReconcileView.as_view()),
    path("workspace/", WorkspaceView.as_view(), name="automation-workspace"),
    path("email-templates/", EmailTemplateView.as_view(), name="automation-email-templates"),
    path("email-drafts/", EmailDraftView.as_view(), name="automation-email-drafts"),
    path("mailbox-status/", MailboxStatusView.as_view(), name="automation-mailbox-status"),
]
