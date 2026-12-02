# Records, nullability, and pattern examples

## Records

Use a record when the type is primarily data and value equality is the contract.
Use a class when identity, mutable lifecycle, or behavior dominates.

```csharp
public sealed record Money(decimal Amount, string Currency);

public readonly record struct Point(double X, double Y);
```

Positional records generate a constructor, public init-only properties, value
equality, `ToString`, and `with` support. `with` copies the record and then
applies `init` assignments; it does not run the primary constructor or a
factory. A constructor-only check is therefore bypassed by `with`. Put the
invariant in the `init` accessor (or a validated copy method) so construction,
object initializers, and `with` all enforce it.

```csharp
public sealed record EmailAddress
{
    private string _value = "";

    public required string Value
    {
        get => _value;
        init => _value = value.Contains('@')
            ? value
            : throw new ArgumentException("Invalid email.", nameof(value));
    }
}
```

A factory alone is not enough: `with { Value = "bad" }` still reaches the
`init` accessor, and a writable `init` property without validation reopens the
invariant on every copy.

```csharp
public sealed record Customer
{
    public required string Id { get; init; }
    public string? MiddleName { get; init; }
}
```

Use `required` with `init` to make initialization explicit. `required` is a C#
11 feature: confirm the project language version and TFM before using it.

## Nullability

- Enable nullable and annotate public boundaries.
- `string?` means "may be null"; `string` means "not null by contract".
- Use `MemberNotNullWhen`/`NotNullWhen` for methods that establish invariants.
- Use `!` only after a check the compiler cannot see; add a comment with the
  invariant.

```csharp
public static bool TryGetName(User user, [NotNullWhen(true)] out string? name)
{
    name = user.Name;
    return name is not null;
}
```

Do not use `#nullable disable` at file or project scope to hide warnings.
Disable at the narrowest legacy boundary and track the remaining work.

## Pattern matching

Record hierarchies are open. An unsealed abstract record has a synthesized
protected copy constructor, so another record can derive from it by passing
an existing base-record value to `base(...)`. A private ordinary constructor
does not block that copy-constructor path; nesting and sealing known leaves
also do not make the abstract base exhaustive. Keep a defensive default arm:
it handles additional derived records but does not prevent them.

```csharp
public abstract record Payment
{
    public sealed record Card(string Brand) : Payment;
    public sealed record Cash : Payment;

    public static decimal Fee(Payment payment) => payment switch
    {
        Payment.Card { Brand: "premium" } => 0m,
        Payment.Card => 1.5m,
        Payment.Cash => 0m,
        _ => throw new ArgumentOutOfRangeException(nameof(payment)),
    };
}
```

The nested sealed variants above are known cases, not a closed hierarchy.
See [C# specification §15.17.4.2 and §15.17.4.4](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/language-specification/classes#151742-copy-constructors).

Property, positional, and list patterns are readable alternatives to nested type
checks.

## Primary sources

- Records:
  https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/builtin-types/record
- Nullable reference types:
  https://learn.microsoft.com/en-us/dotnet/csharp/nullable-references
- Pattern matching:
  https://learn.microsoft.com/en-us/dotnet/csharp/fundamentals/functional/pattern-matching
