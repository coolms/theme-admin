// Cut from the shell's api/api.service.ts: the DTOs of the Mcp (/mcp/tools) endpoints, verbatim.

/** One MCP tool + its governance gate (`GET /api/mcp/tools`, ). */
export interface McpToolGovernanceDto {
    readonly name: string;
    readonly title: string;
    readonly description: string;
    /** Always null: a tool asks what its API counterpart asks, which `access` says. */
    readonly requiredRole: string | null;
    /** What is required: `authenticated`, `route:GET /api/v1/contacts` or `permission:<name>`. */
    readonly access: string;
}

/** The full MCP tool inventory + per-tool governance (admin audit endpoint). */
export interface McpToolCatalogDto {
    readonly count: number;
    readonly tools: McpToolGovernanceDto[];
}
