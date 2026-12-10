/** The sidebar structure, shared by the shell and the command palette. */
export const NAV: { label: string; items: { to: string; label: string }[] }[] = [
  {
    label: "Operate",
    items: [
      { to: "/", label: "Dashboard" },
      { to: "/usage", label: "Usage" },
      { to: "/end-users", label: "End users" },
      { to: "/security", label: "Security" },
      { to: "/audit", label: "Audit" },
      { to: "/routes", label: "Routes" },
      { to: "/keys", label: "Client keys" },
    ],
  },
  {
    label: "Configure",
    items: [
      { to: "/providers", label: "Providers" },
      { to: "/mcp", label: "MCP servers" },
      { to: "/ip-access", label: "IP access" },
      { to: "/users", label: "Users" },
      { to: "/configuration", label: "Configuration" },
      { to: "/access", label: "Access" },
      { to: "/settings", label: "Settings" },
    ],
  },
];
