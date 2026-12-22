"""Pluggable ResourceProvider protocol and registry for cross-workbench resource discovery (ADR-018 Wave A)."""

from __future__ import annotations

from typing import Any, Protocol, runtime_checkable

from ..catalog import StyleCatalogStore
from ..contracts.product_workbench import RepresentationKind
from ..storage.reference_store import ReferenceStore
from ..storage.workspace import WorkspaceStore


def _truncate_title(text: str, max_len: int = 72) -> str:
    cleaned = " ".join(str(text or "").split())
    if len(cleaned) <= max_len:
        return cleaned
    return cleaned[: max_len - 1].rstrip() + "…"


def _matches_query(item: dict[str, Any], query: str) -> bool:
    if not query:
        return True
    haystack = " ".join(
        [
            str(item.get("title") or ""),
            str(item.get("subtitle") or ""),
            str(item.get("note") or ""),
            " ".join(str(t) for t in (item.get("tags") or [])),
        ]
    ).lower()
    return query in haystack


@runtime_checkable
class ResourceProvider(Protocol):
    """Uniform protocol implemented by built-in and plugin resource providers."""

    provider_id: str

    def list_items(self, q: str = "") -> list[dict[str, Any]]: ...


class ExternalReferenceProvider:
    """Provides external inspiration websites, images, and interaction snippets."""

    provider_id = "references"

    def __init__(self, reference_store: ReferenceStore) -> None:
        self.reference_store = reference_store

    def list_items(self, q: str = "") -> list[dict[str, Any]]:
        query = (q or "").strip().lower()
        items: list[dict[str, Any]] = []
        for ref in self.reference_store.list_references():
            item = {
                "provider": self.provider_id,
                "kind": RepresentationKind.EXTERNAL_REF.value,
                "resource_id": ref.ref_id,
                "title": _truncate_title(ref.title),
                "subtitle": ref.url or ref.kind,
                "url": ref.url,
                "image_url": ref.image_url,
                "tags": list(ref.tags),
                "note": ref.notes,
            }
            if _matches_query(item, query):
                items.append(item)
        return items


class StyleAtlasProvider:
    """Provides ConceptWorlds from the Style Atlas catalog."""

    provider_id = "catalog"

    def __init__(self, catalog_store: StyleCatalogStore) -> None:
        self.catalog_store = catalog_store

    def list_items(self, q: str = "") -> list[dict[str, Any]]:
        query = (q or "").strip().lower()
        items: list[dict[str, Any]] = []
        for world in self.catalog_store.load_worlds()[:60]:
            wdict = world.to_dict()
            item = {
                "provider": self.provider_id,
                "kind": "style_world",
                "resource_id": wdict.get("id", ""),
                "title": _truncate_title(wdict.get("name", wdict.get("id", ""))),
                "subtitle": wdict.get("form", ""),
                "url": "",
                "image_url": "",
                "tags": list((wdict.get("facets") or {}).get("emotion") or []),
                "note": (wdict.get("grammar") or {}).get("palette_material", ""),
            }
            if _matches_query(item, query):
                items.append(item)
        return items


class VisualAssetProvider:
    """Provides generated visual artifacts from WorkspaceStore runs."""

    provider_id = "genimages"

    def __init__(self, wstore: WorkspaceStore, *, max_items: int = 240) -> None:
        self.wstore = wstore
        self.max_items = max_items

    def list_items(self, q: str = "") -> list[dict[str, Any]]:
        query = (q or "").strip().lower()
        items: list[dict[str, Any]] = []
        for run in self.wstore.list_runs()[:30]:
            for art in run.artifacts:
                if not art.path:
                    continue
                rel = art.path.lstrip("/")
                item = {
                    "provider": self.provider_id,
                    "kind": "asset",
                    "resource_id": f"{run.run_id}:{art.id}",
                    "title": _truncate_title(art.label or run.title or art.id),
                    "subtitle": f"{run.group or '默认'} · {art.kind.value}",
                    "url": "",
                    "image_url": f"/thumb/{run.run_id}/{rel}",
                    "tags": [run.group] if run.group else [],
                    "note": f"{run.run_id}/{art.id}",
                }
                if _matches_query(item, query):
                    items.append(item)
                if len(items) >= self.max_items:
                    return items
        return items


class CodeRecipeProvider:
    """Provides probe-verified CodeRecipes from StyleCatalogStore."""

    provider_id = "components"

    def __init__(self, catalog_store: StyleCatalogStore) -> None:
        self.catalog_store = catalog_store

    def list_items(self, q: str = "") -> list[dict[str, Any]]:
        query = (q or "").strip().lower()
        items: list[dict[str, Any]] = []
        for rec in self.catalog_store.load_recipes():
            rd = rec.to_dict()
            item = {
                "provider": self.provider_id,
                "kind": RepresentationKind.LIVE_COMPONENT.value,
                "resource_id": rd.get("id", ""),
                "title": _truncate_title(rd.get("title", rd.get("id", ""))),
                "subtitle": f"{rd.get('family_id', '')} · {rd.get('framework', '')}",
                "url": "",
                "image_url": "",
                "tags": [t for t in [rd.get("family_id", ""), rd.get("framework", "")] if t],
                "note": rd.get("layout_pattern", ""),
            }
            if _matches_query(item, query):
                items.append(item)
        return items


class ResourceProviderRegistry:
    """Registry dispatching unified resource catalog queries across registered ResourceProviders."""

    def __init__(self) -> None:
        self._providers: dict[str, ResourceProvider] = {}

    def register(self, provider: ResourceProvider) -> None:
        pid = str(getattr(provider, "provider_id", "") or "").strip().lower()
        if not pid:
            raise ValueError("ResourceProvider.provider_id 不能为空")
        self._providers[pid] = provider

    def list_providers(self) -> list[str]:
        return list(self._providers.keys())

    def get(self, provider_id: str) -> ResourceProvider | None:
        return self._providers.get(str(provider_id or "").strip().lower())

    def query(
        self,
        provider: str = "all",
        q: str = "",
        limit: int = 60,
        offset: int = 0,
    ) -> dict[str, Any]:
        prov = (provider or "all").strip().lower()
        query = (q or "").strip().lower()
        eff_limit = max(1, min(int(limit or 60), 200))
        eff_offset = max(0, int(offset or 0))

        selected: list[ResourceProvider]
        if prov == "all":
            selected = list(self._providers.values())
        else:
            target = self._providers.get(prov)
            selected = [target] if target is not None else []

        items: list[dict[str, Any]] = []
        for p in selected:
            for raw in p.list_items(q=query):
                if not query or _matches_query(raw, query):
                    items.append(raw)

        return {
            "total": len(items),
            "limit": eff_limit,
            "offset": eff_offset,
            "items": items[eff_offset : eff_offset + eff_limit],
        }


def build_default_resource_registry(
    *,
    wstore: WorkspaceStore,
    reference_store: ReferenceStore,
    catalog_store: StyleCatalogStore,
) -> ResourceProviderRegistry:
    """Build a ResourceProviderRegistry pre-populated with all 4 built-in providers."""
    registry = ResourceProviderRegistry()
    registry.register(ExternalReferenceProvider(reference_store))
    registry.register(StyleAtlasProvider(catalog_store))
    registry.register(VisualAssetProvider(wstore))
    registry.register(CodeRecipeProvider(catalog_store))
    return registry
