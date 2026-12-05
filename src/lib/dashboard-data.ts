import "server-only";
import { cache } from "react";
import type { Permission } from "@/lib/permissions";
import type { Ctx } from "@/server/clients";
import { salesFigures } from "@/server/dashboard";
import { getTreasury } from "@/server/treasury";

/** Données partagées entre les tuiles d'une même page : une seule lecture par requête. */
const sales = cache((orgId: string, userId: string, perms: string) => salesFigures({ orgId, userId, permissions: perms.split(",") as Permission[] }));
const treasury = cache((orgId: string, userId: string, perms: string) => getTreasury({ orgId, userId, permissions: perms.split(",") as Permission[] }));

export const salesFor = (ctx: Ctx) => sales(ctx.orgId, ctx.userId, ctx.permissions.join(","));
export const treasuryFor = (ctx: Ctx) => treasury(ctx.orgId, ctx.userId, ctx.permissions.join(","));
