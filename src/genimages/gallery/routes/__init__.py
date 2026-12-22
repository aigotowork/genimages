"""Modular REST API route handlers for GalleryServer."""

from . import (
    agent_routes,
    asset_routes,
    catalog_routes,
    design_routes,
    product_routes,
    reference_routes,
    walkthrough_routes,
)

__all__ = [
    "agent_routes",
    "asset_routes",
    "catalog_routes",
    "design_routes",
    "product_routes",
    "reference_routes",
    "walkthrough_routes",
]
