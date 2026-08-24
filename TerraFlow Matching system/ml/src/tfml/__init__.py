"""tfml — TerraFlow ML subsystem.

Owns labels, attribution windows, negative sampling. Never runs in the request path.
Reads C3 event envelopes; writes immutable C2 tf.model.v1 artifacts.
"""

__version__ = "0.1.0"
