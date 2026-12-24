// Keep the original Vercel entry point usable during DNS migration.
if (location.hostname === "omino.services") {
  for (const [role, subdomain] of Object.entries({ customer: "shop", rider: "rider", merchant: "merchant" })) {
    const link = document.querySelector("#" + role + " a.primary");
    if (link) link.href = "https://" + subdomain + ".omino.services/";
  }
}
