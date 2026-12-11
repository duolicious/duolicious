import html

from starlette.concurrency import run_in_threadpool

import service.api.duotypes as t
from serviceshared.smtp import aws_smtp

FEEDBACK_EMAIL = 'support@duolicious.app'


async def post_feedback(
    req: t.PostFeedback,
    s: t.SessionInfo,
) -> tuple[str, int] | None:
    try:
        await run_in_threadpool(
            aws_smtp.send,
            subject=f'Feedback from {s.person_id}',
            body=f'<p style="white-space: pre-wrap">{html.escape(req.message)}</p>',
            to_addr=FEEDBACK_EMAIL,
            reply_to=s.email,
        )
    except Exception:
        return 'Email request failed', 502
    return None
