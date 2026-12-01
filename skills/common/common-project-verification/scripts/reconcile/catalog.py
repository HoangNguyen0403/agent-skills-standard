#!/usr/bin/env python3
"""Parse opt-in release regression cases from verification kit feature Markdown.

The contract is documented in ``references/kit-contract.md`` section 6. The
parser returns manifest values only: it never runs tests, classifies results,
or treats an absent declaration as release proof.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Union

VERIFY_VALUES = ("auto", "manual")
REGRESSION_VALUES = ("every-release", "on-change")
PRIORITY_VALUES = {"high": "High", "normal": "Normal", "low": "Low"}

_PHYSICAL_LINE_BREAK = re.compile(r"\r\n|[\r\n]")

_HEADING = re.compile(
    r"^ {0,3}(?P<hashes>#{1,6})(?:[ \t]+(?P<text>.*?))?(?:[ \t]+#+)?[ \t]*$"
)
_RELEASE_HEADING = re.compile(r"(?i)^release\s+cases?\b")
_RELEASE_CASE_TITLE = re.compile(
    r"(?i)^release\s+case\s+(?P<id>[A-Za-z][A-Za-z0-9._-]*\d[A-Za-z0-9._-]*)$"
)
_BULLET = re.compile(r"^(?P<indent> *)[-*+][ \t]+(?P<body>.*)$")
_KEY_VALUE = re.compile(r"^(?P<key>[A-Za-z][A-Za-z0-9 _-]*):\s*(?P<value>.*)$")
_AC_REF = re.compile(r"^@AC-\d+$")
_CONTRACT_REF = re.compile(
    r"(?i)^contract\s+(?P<source>[^\s@#,]+)\s+@\s+(?P<revision>[^\s@#,]+)"
    r"\s+#\s+(?P<anchor>[^\s@#,]+)$"
)
_ZEPHYR_KEY = re.compile(r"^[A-Z][A-Z0-9_]*-T\d+$")
_ZEPHYR_PLACEHOLDERS = {"tbd", "tba", "todo", "n/a", "na", "none", "null", "-", "?"}

KNOWN_FIELDS = {
    "expectation": "Expectation",
    "ac": "AC",
    "verify": "Verify",
    "regression": "Regression",
    "priority": "Priority",
    "manual why": "Manual why",
    "steps": "Steps",
    "tests": "Tests",
    "zephyr": "Zephyr",
}
LIST_FIELDS = {"steps", "tests"}
MANUAL_ONLY_FIELDS = ("manual why", "steps", "zephyr")


@dataclass(frozen=True)
class TestIdentity:
    """Runner-native identity the release obligation expects to run."""

    runner: str
    suite: str
    name: str


@dataclass(frozen=True)
class ContractReference:
    """Typed authority reference; resolution happens in the reconciler."""

    declared: str
    source: str
    revision: str
    anchor: str


@dataclass(frozen=True)
class ReleaseCase:
    """One opt-in release obligation parsed from a feature journey file."""

    case_id: str
    feature_path: str
    line: int
    expectation: str
    acceptance: tuple[str, ...]
    contract_references: tuple[ContractReference, ...]
    unresolved_evidence: Optional[str]
    verify: str
    regression: str
    priority: str
    manual_reason: Optional[str]
    steps: tuple[str, ...]
    tests: tuple[TestIdentity, ...]
    zephyr: Optional[str]


@dataclass(frozen=True)
class FeatureFile:
    """Feature journey identity retained for later feature-drift reconciliation."""

    path: str
    sha256: str
    cases: tuple[ReleaseCase, ...]


@dataclass(frozen=True)
class Catalog:
    """Parsed feature files and their flattened release cases."""

    features: tuple[FeatureFile, ...]
    cases: tuple[ReleaseCase, ...]


class CatalogError(ValueError):
    """Rejected or ambiguous release catalog input; carries source location."""

    def __init__(self, path, line, message):
        self.path = path
        self.line = line
        self.message = message
        location = f"{path}:{line}" if line is not None else str(path)
        super().__init__(f"{location}: {message}")


class _CaseDraft:
    def __init__(self, case_id, line):
        self.case_id = case_id
        self.line = line
        self.fields = {}
        self.items = {"steps": [], "tests": []}
        self.item_indent = {}
        self.list_field = None


def parse_catalog(features_directory: Union[str, Path]) -> Catalog:
    """Parse first-line structured release headers in ``features/*.md``.

    A feature without the exact ``release-regression`` opener is legacy input
    and contributes no release cases. Header errors are rejected; content after
    the exact closing fence is ignored. Absence is never release proof.

    Args:
        features_directory: Directory containing feature Markdown files.
    Returns:
        Catalog with feature identities and parsed release cases.
    Usage:
        >>> from tempfile import TemporaryDirectory
        >>> with TemporaryDirectory() as features:
        ...     parse_catalog(features).cases
        ()
    """
    root = Path(features_directory)
    if not root.is_dir():
        raise CatalogError(root, None, "features directory not found or not a directory")

    seen = {}
    features = []
    candidates = sorted(
        (
            path
            for path in root.iterdir()
            if path.is_file()
            and path.suffix.lower() == ".md"
            and path.name.lower() != "readme.md"
        ),
        key=lambda path: path.name,
    )
    for path in candidates:
        try:
            raw = path.read_bytes()
            text = raw.decode("utf-8-sig")
        except (OSError, UnicodeDecodeError) as error:
            raise CatalogError(path, None, f"cannot read feature file: {error}") from error
        rel = path.relative_to(root).as_posix()
        cases = _parse_feature(text, rel, seen)
        features.append(
            FeatureFile(
                path=rel,
                sha256=hashlib.sha256(raw).hexdigest(),
                cases=tuple(cases),
            )
        )
    return Catalog(
        features=tuple(features),
        cases=tuple(case for feature in features for case in feature.cases),
    )


def _parse_feature(text, rel, seen):
    lines = _PHYSICAL_LINE_BREAK.split(text)
    if text.endswith(("\r", "\n")):
        lines.pop()
    if not lines or lines[0] != "```release-regression":
        return []

    cases = []
    draft = None
    for number, line in enumerate(lines[1:], start=2):
        if line == "```":
            if draft is not None:
                cases.append(_finalize(draft, rel))
            if not cases:
                raise CatalogError(rel, number, "structured release header is empty")
            return cases

        if (
            line.lstrip().startswith(("```", "~~~"))
            or re.match(r"^ *[-*+][ \t]+(?:`{3,}|~{3,})", line)
        ):
            raise CatalogError(
                rel,
                number,
                "nested fences are not allowed in a structured release header",
            )
        if not line.strip():
            continue

        heading = _HEADING.match(line)
        if heading:
            if line.startswith(" "):
                raise CatalogError(
                    rel, number, "release case headings must start at column 1"
                )
            title = (heading.group("text") or "").strip()
            if not _RELEASE_HEADING.match(title):
                raise CatalogError(
                    rel,
                    number,
                    "only Release case headings are allowed in a structured release header",
                )
            match = _RELEASE_CASE_TITLE.match(title)
            if not match:
                raise CatalogError(
                    rel,
                    number,
                    'release case heading must be "Release case <ID>" '
                    "with a stable ID containing a digit",
                )
            if draft is not None:
                cases.append(_finalize(draft, rel))
            case_id = match.group("id")
            if case_id in seen:
                first_path, first_line = seen[case_id]
                raise CatalogError(
                    rel,
                    number,
                    f"duplicate case id {case_id} (first declared at "
                    f"{first_path}:{first_line})",
                )
            seen[case_id] = (rel, number)
            draft = _CaseDraft(case_id, number)
            continue

        if line.lstrip().startswith("#"):
            raise CatalogError(rel, number, "malformed release case heading")
        if draft is None:
            raise CatalogError(
                rel,
                number,
                "unexpected content before the first Release case heading",
            )

        bullet = _BULLET.match(line)
        if bullet:
            indent = len(bullet.group("indent"))
            body = bullet.group("body")
            if indent < 2:
                key_value = _KEY_VALUE.match(body)
                if key_value:
                    key = _normalize_key(key_value.group("key"))
                    if key in KNOWN_FIELDS:
                        draft = _capture_field(
                            draft, rel, number, key, key_value.group("value")
                        )
                        continue
                    raise CatalogError(
                        rel, number, f"unknown field {body!r} in release case"
                    )
                raise CatalogError(
                    rel,
                    number,
                    f"release-case bullet {body!r} must be a known field or an "
                    "indented Steps/Tests item",
                )

            if draft.list_field is None:
                raise CatalogError(
                    rel,
                    number,
                    f"orphaned list item {body!r} in release case; "
                    "open a Steps or Tests list first",
                )
            first_indent = draft.item_indent.get(draft.list_field)
            if first_indent is None:
                draft.item_indent[draft.list_field] = indent
            elif indent != first_indent:
                raise CatalogError(
                    rel,
                    number,
                    f"{KNOWN_FIELDS[draft.list_field]} items must share one indentation",
                )
            draft.items[draft.list_field].append((body.strip(), number))
            continue

        raise CatalogError(rel, number, "unexpected content in structured release header")

    raise CatalogError(
        rel,
        len(lines),
        "unterminated structured release header; expected an exact ``` terminator",
    )


def _normalize_key(key):
    return re.sub(r"[\s_-]+", " ", key.strip().lower())


def _capture_field(draft, rel, number, key, value):
    label = KNOWN_FIELDS[key]
    if key in draft.fields:
        raise CatalogError(rel, number, f"duplicate {label} field in release case")
    draft.fields[key] = (value.strip(), number)
    draft.list_field = key if key in LIST_FIELDS else None
    return draft


def _finalize(draft, rel):
    case_id = draft.case_id
    fields = draft.fields

    def single(key):
        entry = fields.get(key)
        if entry is None or not entry[0]:
            raise CatalogError(
                rel,
                draft.line,
                f"release case {case_id} requires a non-empty {KNOWN_FIELDS[key]} field",
            )
        return entry

    expectation = single("expectation")[0]

    verify_entry = fields.get("verify")
    if verify_entry is None or not verify_entry[0]:
        raise CatalogError(rel, draft.line, f"release case {case_id} requires Verify")
    verify = verify_entry[0].lower()
    if verify not in VERIFY_VALUES:
        raise CatalogError(
            rel,
            verify_entry[1],
            f"invalid Verify value {verify_entry[0]!r}; expected auto or manual",
        )

    regression_entry = fields.get("regression")
    if regression_entry is None or not regression_entry[0]:
        raise CatalogError(rel, draft.line, f"release case {case_id} requires Regression")
    regression = regression_entry[0].lower()
    if regression not in REGRESSION_VALUES:
        raise CatalogError(
            rel,
            regression_entry[1],
            f"invalid Regression value {regression_entry[0]!r}; "
            "expected every-release or on-change",
        )

    priority_entry = fields.get("priority")
    if priority_entry is None or not priority_entry[0]:
        raise CatalogError(rel, draft.line, f"release case {case_id} requires Priority")
    priority = PRIORITY_VALUES.get(priority_entry[0].lower())
    if priority is None:
        raise CatalogError(
            rel,
            priority_entry[1],
            f"invalid Priority value {priority_entry[0]!r}; expected High, Normal, or Low",
        )

    acceptance, contracts, unresolved = _parse_authority(fields, rel, draft.line, case_id)

    steps = ()
    tests = ()
    manual_reason = None
    zephyr = None

    if verify == "auto":
        tests = _automated_tests(draft, rel, case_id)
        for key in MANUAL_ONLY_FIELDS:
            entry = fields.get(key)
            if entry is not None:
                raise CatalogError(
                    rel,
                    entry[1],
                    f"{KNOWN_FIELDS[key]} applies only to manual cases",
                )
    else:
        tests_entry = fields.get("tests")
        if tests_entry is not None:
            raise CatalogError(
                rel,
                tests_entry[1],
                "Tests applies only to automated cases; "
                "declare the automated and manual obligations as separate cases",
            )
        manual_reason = single("manual why")[0]
        steps = _list_items(draft, "steps", rel, case_id)
        zephyr_entry = fields.get("zephyr")
        if zephyr_entry is not None:
            zephyr = zephyr_entry[0]
            if not zephyr or zephyr.lower() in _ZEPHYR_PLACEHOLDERS:
                raise CatalogError(
                    rel,
                    zephyr_entry[1],
                    "placeholder Zephyr reference; provide an existing case key",
                )
            if not _ZEPHYR_KEY.match(zephyr):
                raise CatalogError(
                    rel,
                    zephyr_entry[1],
                    f"invalid Zephyr key {zephyr!r}; expected PROJECT-T123",
                )
        if not steps and zephyr is None:
            raise CatalogError(
                rel,
                draft.line,
                "manual case requires usable Steps or an existing Zephyr case key",
            )

    return ReleaseCase(
        case_id=case_id,
        feature_path=rel,
        line=draft.line,
        expectation=expectation,
        acceptance=acceptance,
        contract_references=contracts,
        unresolved_evidence=unresolved,
        verify=verify,
        regression=regression,
        priority=priority,
        manual_reason=manual_reason,
        steps=steps,
        tests=tests,
        zephyr=zephyr,
    )


def _parse_authority(fields, rel, line, case_id):
    entry = fields.get("ac")
    if entry is None or not entry[0]:
        raise CatalogError(
            rel,
            line,
            f'release case {case_id} requires AC references (@AC-n), '
            'typed contract references, or "AC: unresolved: <reason>"',
        )
    raw = entry[0]
    if raw.lower().startswith("unresolved:"):
        if "," in raw:
            raise CatalogError(
                rel,
                entry[1],
                "unresolved evidence must be the only AC value; "
                "do not combine it with references",
            )
        reason = raw.split(":", 1)[1].strip()
        if not reason:
            raise CatalogError(
                rel, entry[1], "unresolved AC marker requires a non-empty reason"
            )
        return (), (), reason

    tokens = [token.strip() for token in raw.split(",")]
    if not all(tokens):
        raise _authority_error(rel, entry[1])
    acceptance = []
    contracts = []
    for token in tokens:
        if token.startswith("@"):
            if not _AC_REF.match(token):
                raise _authority_error(rel, entry[1])
            acceptance.append(token)
        elif token.lower().startswith("contract "):
            match = _CONTRACT_REF.match(token)
            if not match:
                raise CatalogError(
                    rel,
                    entry[1],
                    'contract reference must be "contract <source> '
                    '@ <revision> # <section-or-id>"',
                )
            contracts.append(
                ContractReference(
                    declared=token,
                    source=match.group("source"),
                    revision=match.group("revision"),
                    anchor=match.group("anchor"),
                )
            )
        else:
            raise _authority_error(rel, entry[1])
    return tuple(acceptance), tuple(contracts), None


def _authority_error(rel, line):
    return CatalogError(
        rel,
        line,
        'case requires AC references (@AC-n), typed contract references, '
        'or "AC: unresolved: <reason>"',
    )


def _automated_tests(draft, rel, case_id):
    entry = draft.fields.get("tests")
    if entry is None:
        raise CatalogError(
            rel,
            draft.line,
            f"automated case {case_id} requires at least one Tests entry",
        )
    if entry[0]:
        raise CatalogError(
            rel,
            entry[1],
            "Tests must be a bullet list; one runner :: suite :: full test name per indented item",
        )
    items = draft.items["tests"]
    if not items:
        raise CatalogError(
            rel,
            entry[1],
            f"automated case {case_id} requires at least one Tests entry",
        )
    tag = f"[{case_id}]"
    identities = []
    seen = {}
    for value, number in items:
        parts = value.split(" :: ", 2)
        if len(parts) != 3 or not all(part.strip() for part in parts):
            raise CatalogError(
                rel,
                number,
                f"invalid test identity {value!r}; "
                "expected runner :: suite :: full test name",
            )
        runner, suite, name = (part.strip() for part in parts)
        if tag not in name:
            raise CatalogError(
                rel,
                number,
                f"test identity must carry the exact case tag {tag} "
                "in its full test name",
            )
        identity = TestIdentity(runner=runner, suite=suite, name=name)
        if identity in seen:
            raise CatalogError(
                rel,
                number,
                f"duplicate test identity {value!r} in release case {case_id}",
            )
        seen[identity] = number
        identities.append(identity)
    return tuple(identities)


def _list_items(draft, key, rel, case_id):
    entry = draft.fields.get(key)
    if entry is None:
        return ()
    if entry[0]:
        raise CatalogError(
            rel,
            entry[1],
            f"{KNOWN_FIELDS[key]} must be a bullet list with one item per indented bullet",
        )
    items = draft.items[key]
    if not items:
        raise CatalogError(
            rel,
            entry[1],
            f"release case {case_id} declares {KNOWN_FIELDS[key]} without items",
        )
    values = []
    for value, number in items:
        if not value:
            raise CatalogError(rel, number, f"{KNOWN_FIELDS[key]} item cannot be empty")
        values.append(value)
    return tuple(values)
