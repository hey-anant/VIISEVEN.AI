"use client";
import PricingModel from "@/components/custom/PricingModel";
import { UserDetailContext } from "@/context/UserDetailContext";
import Lookup from "@/data/Lookup";
import React, { useContext } from "react";

export const dynamic = "force-dynamic";

const Pricing = () => {
  const { userDetail } = useContext(UserDetailContext);

  return (
    <div className="mt-10 flex flex-col items-center w-full p-10 md:px-32 lg:px-40">
      <h2 className="font-bold text-5xl text-foreground">Pricing</h2>
      <p className="text-muted-foreground max-w-xl text-center mt-4">
        {Lookup.PRICING_DESC}
      </p>

      <div className="p-5 border border-border bg-card rounded-xl w-full flex justify-between mt-7 items-center">
        <h2 className="text-lg text-foreground">
          <span className="font-bold">{userDetail?.token ?? 0}</span> Token Left
        </h2>
        <div className="text-right">
          <h2 className="font-medium text-foreground">Need more tokens?</h2>
          <p className="text-sm text-muted-foreground">Upgrade your plan below</p>
        </div>
      </div>
      <PricingModel />
    </div>
  );
};

export default Pricing;
