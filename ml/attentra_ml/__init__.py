"""Attentra offline training pipeline (self-improving routing, step 6).

Trains model quality from logged outcomes and eval results, and publishes a
versioned lookup table to RoutingArtifact "quality-model". The TypeScript
router only loads that table; nothing here runs on the request path.
"""
