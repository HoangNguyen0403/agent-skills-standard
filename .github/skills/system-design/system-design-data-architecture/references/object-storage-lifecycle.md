# Object Storage Lifecycle and Cost

Load for `s3 lifecycle` or `object storage lifecycle` design advice: transitions, expiration, versioning, incomplete multipart uploads, Object Lock, Intelligent-Tiering, and restore deadlines. This is a read-only decision record. Do not call `PutBucketLifecycleConfiguration`, delete, restore, or copy objects, or change tiers; hand off an approved proposal.

## Rule

Lifecycle is a recovery decision before it is a cost decision. Inventory the exact scope and every affected version, prove protection and recovery, then separate transition from deletion. Withhold expiry advice when retention, holds, replica/backup scope, version-specific recovery, or inventory access is unknown. Never invent expiry days and never claim savings from list prices alone.

## Inventory before advice

Build the scope from the rule filter, not from the bucket name:

- Rule filters combine one prefix, zero or more tags, and object-size bounds. An empty filter means the whole bucket. Tag rules are evaluated daily and re-checked at execution; removing a tag does not reliably cancel a queued action, and rule propagation can lag.
- `ListObjectVersions` enumerates versions and delete markers; use it to establish the candidate set. S3 Inventory (configured for all versions) supplies scheduled counts and metadata but is eventually consistent, so it does not replace enumeration of an edge case. Record per version: `VersionId`, `IsLatest`, `DeleteMarker`, storage class, size, replication status, retention mode/retain-until, legal-hold state, and tags where the rule uses them. Inventory omits tags, so read tags per candidate or maintain a tag index.
- Treat inaccessible or unreadable versions as unknown, not absent. Withhold advice until permissions or archived-state access is resolved.
- S3 Inventory filters by bucket or prefix, not tag. For a tag-scoped rule, build the candidate set from object tagging and state how tag drift is re-checked.
- Incomplete multipart uploads are not object versions and are absent from object inventory. List them by prefix with `ListMultipartUploads`; inspect part sizes and the initiating principal.

## Distinguish the actions

| Action | What it does | Decision constraint |
| --- | --- | --- |
| Transition (`Transition`, `NoncurrentVersionTransition`) | Moves current or noncurrent versions to another class | Asynchronous; minimum-duration and per-object request charges; objects under 128 KB are excluded by default; Glacier Flexible Retrieval and Deep Archive require restore, Glacier Instant Retrieval does not |
| Expire current version (`Expiration`) | In a versioned bucket, adds a delete marker and makes the prior version noncurrent | Does not delete noncurrent versions; no action when a delete marker is already current; can remove an expired object delete marker when it is the only remaining version |
| Expire noncurrent versions (`NoncurrentVersionExpiration`) | Permanently deletes noncurrent versions | Irreversible; this is where overwritten versions and delete-marker history are actually removed |
| Abort incomplete multipart uploads (`AbortIncompleteMultipartUpload`) | Stops uploads after a maximum age and frees parts | Prefix-scoped only; a rule with an object-tag filter cannot contain this action |
| Remove expired delete markers (`ExpiredObjectDeleteMarker`) | Removes a delete marker only when no noncurrent versions remain | Not a general cleanup; a current delete marker is not permanent noncurrent deletion |

A current delete marker hides the current key but leaves noncurrent versions intact. Object Lock protects version bytes from deletion or overwrite; it does not prevent a simple `DELETE` from adding a delete marker and hiding the current key.

## Protect recovery

- Object Lock retention and legal holds block permanent deletion of the protected version; compliance-mode retention cannot be shortened. Lifecycle takes no action on noncurrent versions that have Object Lock configuration applied. Record the retain-until date and legal-hold state for each affected version.
- Replication is not a backup for lifecycle actions: lifecycle transitions and expirations are not replicated, lifecycle-created delete markers are not replicated even when user-action delete-marker replication is enabled, and a version-ID delete is not replicated. Verify the destination's own retention and recovery path, or deletion may remove the only recoverable copy.
- Before recommending expiration, require two distinct proofs bound to the exact affected `VersionId`: an independent backup/replica retains that version's recoverable bytes beyond the proposed scoped expiry; and a prior, separately authorized end-to-end drill recovered usable, verified bytes from that surviving copy within the applicable end-to-end deadline. A source restore or copy performed before expiry alone does not prove the surviving copy can recover the version after expiry. A `GetObject` or `HeadObject` read is not a restore or copy. Withhold expiry if either proof is absent, unverified, or does not cover the exact version and deadline.
- Restore is deadline-bound and product-specific: Glacier Instant Retrieval has no restore and is available by `GET`; Glacier Flexible Retrieval is 1–5 minutes expedited, 3–5 hours standard, 5–12 hours bulk; Deep Archive is within 12 hours standard and within 48 hours bulk. Those are nominal retrieval times, not end-to-end recovery: a 12-hour nominal retrieval leaves no margin for a 12-hour end-to-end deadline. Restored copies expire and are not durable recovery.
- Withhold expiry while any of these is unknown: applicable retention or holds, replica/backup coverage and survival beyond scoped expiry, version-specific recovery from that surviving copy within the applicable end-to-end deadline, or a current accessible inventory.

## Intelligent-Tiering comparison

Use Intelligent-Tiering for unknown or changing access, not as a default. Compare with inventory counts:

- **Access uncertainty:** it tiers on no-access (30 days to Infrequent Access, 90 days to Archive Instant Access; optional 90/180+ days to Archive/Deep Archive Access). Deterministic lifecycle rules need a known access pattern.
- **Object size:** monitoring eligibility starts at 128 KB. Objects smaller than 128 KB are not monitored and stay in Frequent Access. Transition and monitoring charges accrue per object, so count both sides of the 128 KB boundary before comparing.
- **Monitoring cost:** a monthly monitoring and automation charge applies per monitored object (128 KB and above); multiply by measured object count, then compare with the storage delta and transition request charges. Do not present a percentage saving.
- **Restore latency:** Frequent, Infrequent, and Archive Instant Access stay millisecond; optional Archive Access adds 3–5 hours standard restore; Deep Archive Access adds 12 hours standard / 48 hours bulk. Reject the option when the deadline cannot absorb the nominal retrieval time plus authorization, copy, and verification.
- **Minimum durations:** Intelligent-Tiering has no minimum storage duration and no retrieval fee for standard/bulk restore; Standard-IA/One Zone-IA require 30 days, Glacier Instant/Flexible 90 days, Deep Archive 180 days. Early transition or deletion is still billed.

## Output

Return a read-only proposal with scope inventory counts and bytes; actions separated as transition, multipart abortion, noncurrent expiration, and delete-marker cleanup; blocked items and missing evidence; an Intelligent-Tiering comparison using measured counts; and the separately authorized end-to-end recovery-drill result against the deadline. State that no savings or restorability is proven until the plan is applied and measured.

## Sources

- [Lifecycle configuration elements](https://docs.aws.amazon.com/AmazonS3/latest/userguide/intro-lifecycle-rules.html)
- [Expiring objects](https://docs.aws.amazon.com/AmazonS3/latest/userguide/lifecycle-expire-general-considerations.html)
- [Transition considerations](https://docs.aws.amazon.com/AmazonS3/latest/userguide/lifecycle-transition-general-considerations.html)
- [Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html)
- [Replication scope](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication-what-is-isnot-replicated.html)
- [S3 Inventory](https://docs.aws.amazon.com/AmazonS3/latest/userguide/storage-inventory.html)
- [Intelligent-Tiering](https://docs.aws.amazon.com/AmazonS3/latest/userguide/intelligent-tiering-overview.html)
- [Archive retrieval options](https://docs.aws.amazon.com/AmazonS3/latest/userguide/restoring-objects-retrieval-options.html)
