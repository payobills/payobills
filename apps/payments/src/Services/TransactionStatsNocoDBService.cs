using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;
using Payobills.Payments.NocoDB;
using Payobills.Payments.Services.Contracts;
using Payobills.Payments.Services.Contracts.DTOs;

namespace Payobills.Payments.Services;

public class TransactionStatsNocoDBService : ITransactionStatsService
{
    // Stats are aggregate counts over the whole transactions table (NocoDB group-by / count),
    // which is slow on the homelab. A short TTL keeps the home page and summary page snappy on
    // repeat loads while still reflecting new/parsed transactions within a minute.
    private static readonly TimeSpan StatsCacheTtl = TimeSpan.FromSeconds(45);

    private readonly NocoDBClientService nocoDBClientService;
    private readonly IMemoryCache cache;

    public TransactionStatsNocoDBService(NocoDBClientService nocoDBClientService, IMemoryCache cache)
    {
        this.nocoDBClientService = nocoDBClientService;
        this.cache = cache;
    }

    public async Task<IEnumerable<TransactionStatDTO>> GetTransactionStatsAsync(TransactionStatsFiltersInput? filters)
    {
        var scope = filters?.Scope;
        var fromDate = filters?.FromDate;

        var tasks = new List<Task<IEnumerable<TransactionStatDTO>>>();

        if (scope is null or TransactionStatScope.Parse)
            tasks.Add(Cached(TransactionStatScope.Parse, fromDate, GetParseStatsAsync));
        if (scope is null or TransactionStatScope.Tags)
            tasks.Add(Cached(TransactionStatScope.Tags, fromDate, GetTagStatsAsync));
        if (scope is null or TransactionStatScope.Currency)
            tasks.Add(Cached(TransactionStatScope.Currency, fromDate, GetCurrencyStatsAsync));

        var results = await Task.WhenAll(tasks);
        return results.SelectMany(r => r);
    }

    // GetOrCreateAsync does not cache when the factory throws, so a NocoDB failure is never cached.
    private async Task<IEnumerable<TransactionStatDTO>> Cached(
        TransactionStatScope scope,
        string? fromDate,
        Func<string?, Task<IEnumerable<TransactionStatDTO>>> factory)
    {
        var stats = await cache.GetOrCreateAsync($"transaction-stats:{scope}:{fromDate}", entry =>
        {
            entry.AbsoluteExpirationRelativeToNow = StatsCacheTtl;
            return factory(fromDate);
        });

        return stats ?? Enumerable.Empty<TransactionStatDTO>();
    }

    private async Task<IEnumerable<TransactionStatDTO>> GetParseStatsAsync(string? fromDate)
    {
        var filterUrlParam = string.IsNullOrEmpty(fromDate)
            ? string.Empty
            : $"where=(PaidAt,gte,{fromDate})";

        var page = await nocoDBClientService.GetGroupByAsync<Dictionary<string, JsonElement>>(
            "payobills", "transactions", "ParseStatus", filterUrlParam);

        var rows = (page?.List ?? Enumerable.Empty<Dictionary<string, JsonElement>>()).ToList();

        int CountWhere(IEnumerable<string> statuses)
        {
            var set = new HashSet<string>(statuses, StringComparer.OrdinalIgnoreCase);
            return rows
                .Where(r => r.TryGetValue("ParseStatus", out var v) && set.Contains(v.GetString() ?? ""))
                .Sum(r => r.TryGetValue("count", out var c) ? c.GetInt32() : 0);
        }

        var total = rows.Sum(r => r.TryGetValue("count", out var c) ? c.GetInt32() : 0);

        return new List<TransactionStatDTO>
        {
            new TransactionStatDTO { Stat = "total",      Value = total.ToString() },
            new TransactionStatDTO { Stat = "completed",  Value = CountWhere(new[] { "ParsedV1", "Parsed", "OcrParsedV1" }).ToString() },
            new TransactionStatDTO { Stat = "notStarted", Value = CountWhere(new[] { "NotStarted" }).ToString() },
            new TransactionStatDTO { Stat = "pending",    Value = CountWhere(new[] { "Parsing" }).ToString() },
            new TransactionStatDTO { Stat = "failed",     Value = CountWhere(new[] { "FailedV1", "OcrFailedV1" }).ToString() },
        };
    }

    private async Task<IEnumerable<TransactionStatDTO>> GetTagStatsAsync(string? fromDate)
    {
        string TaggedFilter() => string.IsNullOrEmpty(fromDate)
            ? "where=(Tags,isnotblank)"
            : $"where=(Tags,isnotblank)~and(PaidAt,gte,{fromDate})";

        string UntaggedFilter() => string.IsNullOrEmpty(fromDate)
            ? "where=(Tags,isblank)"
            : $"where=(Tags,isblank)~and(PaidAt,gte,{fromDate})";

        var taggedTask = nocoDBClientService.GetCountAsync("payobills", "transactions", TaggedFilter());
        var untaggedTask = nocoDBClientService.GetCountAsync("payobills", "transactions", UntaggedFilter());

        await Task.WhenAll(taggedTask, untaggedTask);

        return new List<TransactionStatDTO>
        {
            new TransactionStatDTO { Stat = "tagged",   Value = taggedTask.Result.ToString() },
            new TransactionStatDTO { Stat = "untagged", Value = untaggedTask.Result.ToString() },
        };
    }

    private async Task<IEnumerable<TransactionStatDTO>> GetCurrencyStatsAsync(string? fromDate)
    {
        var filterUrlParam = string.IsNullOrEmpty(fromDate)
            ? string.Empty
            : $"where=(PaidAt,gte,{fromDate})";

        var page = await nocoDBClientService.GetGroupByAsync<Dictionary<string, JsonElement>>(
            "payobills", "transactions", "Currency", filterUrlParam);

        var rows = page?.List ?? Enumerable.Empty<Dictionary<string, JsonElement>>();

        return rows
            .Where(r => r.TryGetValue("Currency", out var v) && !string.IsNullOrEmpty(v.GetString()))
            .Select(r => new TransactionStatDTO
            {
                Stat = $"currency_{r["Currency"].GetString()!.ToLowerInvariant()}",
                Value = (r.TryGetValue("count", out var c) ? c.GetInt32() : 0).ToString(),
            })
            .ToList(); // materialize: this result is cached, so don't hold a lazy query over the response
    }
}
