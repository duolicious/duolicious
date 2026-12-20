"""The matching models, as application-level database triggers.

Each model declares which tables and columns it reads (`watched`) and how
to recompute one person (`fire`); the trigger layer
(serviceshared/database/triggers.py) does the rest. Adding a model means
adding a module here and appending it to `MODELS` -- the entrypoints
install that tuple at startup, and no call site anywhere changes.
"""
from serviceshared.database.triggers import Trigger
from serviceshared.matching import answervector, clubs, kv, personality

MODELS: tuple[Trigger, ...] = (
    personality.MODEL,
    answervector.MODEL,
    clubs.MODEL,
    kv.MODEL,
)
