/** The sidebar structure, shared by the shell and the command palette. */
export interface NavItem {
  to: string;
  label: string;
  /** Indented sub-pages shown under this item while one of them is open. */
  children?: { to: string; label: string }[];
}

export const NAV: { label: string; items: NavItem[] }[] = [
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
      {
        to: "/mcp",
        label: "MCP servers",
        children: [
          { to: "/mcp/analytics", label: "Analytics" },
          { to: "/mcp/configuration", label: "Configuration" },
        ],
      },
      { to: "/ip-access", label: "IP access" },
      { to: "/users", label: "Users" },
      { to: "/configuration", label: "Configuration" },
      { to: "/access", label: "Access" },
      { to: "/trash", label: "Trash" },
      { to: "/settings", label: "Settings" },
    ],
  },
];
