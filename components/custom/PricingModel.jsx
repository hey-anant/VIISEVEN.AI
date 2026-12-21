import Lookup from "@/data/Lookup";
import React from "react";
import { Button } from "../ui/button";
import { toast } from "sonner";

const PricingModel = () => {
  return (
    <div className="mt-6 text-foreground grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 w-full">
      {Lookup.PRICING_OPTIONS.map((pricing, index) => (
        <div className="border border-border bg-card rounded-xl p-5 flex flex-col gap-2" key={index}>
          <h2 className="font-bold text-2xl">{pricing.name}</h2>
          <h2 className="font-medium text-lg text-blue-500">{pricing.tokens}</h2>
          <p className="text-sm text-muted-foreground flex-1">{pricing.desc}</p>

          <h2 className="font-bold text-4xl text-center my-4">${pricing.price}</h2>
          <Button
            className="cursor-pointer"
            onClick={() => toast.info(`${pricing.name} plan — payment integration coming soon!`)}
          >
            Upgrade to {pricing.name}
          </Button>
        </div>
      ))}
    </div>
  );
};

export default PricingModel;
