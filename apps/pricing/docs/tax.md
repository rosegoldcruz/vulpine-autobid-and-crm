# U.S. sales tax for cabinet proposals

In the proposal workspace, enter the complete delivery street address, city,
state and ZIP. The form accepts all 50 states and the District of Columbia.

- **Check local rate** reads the address rate and shows the state, county, city
  and district components returned by TaxJar or Avalara. It is a reference rate.
- **Calculate quote tax** uses TaxJar's order calculation with the exact cabinet,
  handle and shipping amounts. TaxJar uses the connected seller account's
  address and tax settings to determine collection and sourcing.
- **Manual rate** records the percentage entered by the operator and applies it
  to cabinets and handles under the existing manual pricing policy.
- **Document an applicable tax exemption** takes the authority, evidence and
  effective dates and binds the signed record to the delivery address.

The order calculation uses the provider's current rates. The saved tax result
includes the quote date as a revision check along with the actual lookup
timestamp. A different quote date or a change to the order or delivery address
requires a new automatic calculation. Automatic results expire after 24 hours.
Installation and assembly contracts need a separately verified tax treatment.
A provider error, incomplete response or missing seller nexus leaves automatic
quote tax pending, with a reason shown in the app.

Tax changes the payable customer total. Product cost, gross profit and margin
use their existing calculation. The customer PDF shows the tax amount and
source. A taxable shipping charge contributes to the provider's taxable amount.

## Provider setup

Use the existing server-side secret configuration for the pricing and bidding
services. Set `TAXJAR_API_TOKEN` with access to order calculations and configure
the seller's address and applicable state settings in TaxJar. Address checking
also supports `AVALARA_ACCOUNT_ID` and `AVALARA_LICENSE_KEY`; when both providers
are configured, TaxJar takes precedence. The browser and the agent tools use the
same authenticated, address-bound tax workflow.

The local test suite uses synthetic provider responses. Verify authorized live
lookups with the connected account before using the new calculation in customer
documents. For provider request and response details, see the [TaxJar API
reference](https://developers.taxjar.com/api/reference/) and [Avalara address
rate reference](https://developer.avalara.com/api-reference/avatax/rest/v2/methods/TaxContent/TaxRatesByAddress/).
