"use client";
import { useTr } from "#i18n";
import { createParty } from "@/actions/party";
import { CallButton } from "./form";
import { Icon } from "./icons";
export const PartyButton = ({ episodeId }: { episodeId: number }) => { const tr = useTr(); return <CallButton action={createParty} input={{ episodeId }} className="btn btn-line"><Icon name="group" />{tr("Guarda in gruppo")}</CallButton>; };
