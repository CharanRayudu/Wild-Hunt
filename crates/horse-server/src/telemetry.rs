//! Observability (Phase 4): OpenTelemetry traces via OTLP/HTTP when
//! OTEL_EXPORTER_OTLP_ENDPOINT is set; structured fmt tracing otherwise.
//! Security audit events remain a separate protected record (§7) — telemetry
//! is operational data, never the audit trail.
use opentelemetry::trace::TracerProvider as _;
use opentelemetry_otlp::WithExportConfig;
use opentelemetry_sdk::{trace::SdkTracerProvider, Resource};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};

pub fn init() -> Option<SdkTracerProvider> {
    let fmt = tracing_subscriber::fmt::layer();
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("horse=info"));
    match std::env::var("OTEL_EXPORTER_OTLP_ENDPOINT") {
        Ok(endpoint) if !endpoint.is_empty() => {
            match opentelemetry_otlp::SpanExporter::builder().with_http().with_endpoint(endpoint).build() {
                Ok(exporter) => {
                    let provider = SdkTracerProvider::builder()
                        .with_batch_exporter(exporter)
                        .with_resource(Resource::builder().with_service_name("horse-server").build())
                        .build();
                    let tracer = provider.tracer("horse-server");
                    opentelemetry::global::set_tracer_provider(provider.clone());
                    let _ = tracing_subscriber::registry().with(filter).with(fmt)
                        .with(tracing_opentelemetry::layer().with_tracer(tracer)).try_init();
                    Some(provider)
                }
                Err(e) => {
                    let _ = tracing_subscriber::registry().with(filter).with(fmt).try_init();
                    eprintln!("OTLP exporter init failed ({e}); continuing with local tracing");
                    None
                }
            }
        }
        _ => {
            let _ = tracing_subscriber::registry().with(filter).with(fmt).try_init();
            None
        }
    }
}
