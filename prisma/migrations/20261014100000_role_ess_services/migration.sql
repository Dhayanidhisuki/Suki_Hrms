-- 20261014100000_role_ess_services
--
-- Per-role switch for the ESS "Services" menu (leave, permission, OD, WFH ...).
-- Admin turns it on or off per role in Admin > Roles. Additive column that
-- defaults to ON, so every existing role keeps (or gains) the menu until an
-- admin switches it off.

ALTER TABLE [dbo].[Role] ADD [essServicesEnabled] BIT NOT NULL
    CONSTRAINT [Role_essServicesEnabled_df] DEFAULT 1;
