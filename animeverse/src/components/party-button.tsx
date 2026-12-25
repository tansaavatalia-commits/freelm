"use client";
import { createParty } from "@/actions/party";
import { CallButton } from "./form";
import { Icon } from "./icons";
export const PartyButton = ({ episodeId }: { episodeId: number }) => <CallButton action={createParty} input={{ episodeId }} className="btn btn-line"><Icon name="group" />Guarda in gruppo</CallButton>;
