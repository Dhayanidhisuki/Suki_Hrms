-- 20261014140000_role_ess_hidden_items
--
-- Lets an admin hide individual items inside a role's ESS Services menu
-- (e.g. keep Leave and Permission, hide Comp-Off). JSON array of hrefs; NULL
-- means nothing is hidden. Additive nullable column.

ALTER TABLE [dbo].[Role] ADD [essServicesHidden] NVARCHAR(MAX) NULL;
